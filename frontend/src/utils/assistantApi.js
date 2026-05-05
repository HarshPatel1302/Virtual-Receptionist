const API_BASE = import.meta.env.VITE_API_BASE || ""; // Relative to trigger Vite proxy (chat, tools)
const DEFAULT_VISITOR_BASE_URL = import.meta.env.VITE_VISITOR_API_BASE || (import.meta.env.DEV ? "/visitor-api" : "https://stggateapi.cubeone.in/api");
const UPLOAD_PATH = "/api/v1/upload-cover";

function getStoredAuthToken() {
  return localStorage.getItem("authToken") || "";
}

function getAuthHeaders() {
  const token = getStoredAuthToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function getVisitorBaseUrl() {
  const stored = localStorage.getItem("visitorBaseUrl");
  if (import.meta.env.DEV && stored === "/api") return DEFAULT_VISITOR_BASE_URL;
  return stored || DEFAULT_VISITOR_BASE_URL;
}

function resolveUrl(baseUrl, pathname) {
  const trimmedBase = String(baseUrl || "").replace(/\/+$/, "");
  const cleanPath = String(pathname || "").replace(/^\/+/, "");

  if (!trimmedBase) return `/${cleanPath}`;
  if (trimmedBase.startsWith("/")) {
    return `${trimmedBase}/${cleanPath}`;
  }

  return new URL(cleanPath, `${trimmedBase}/`).toString();
}

function handleUnauthorized() {
  localStorage.removeItem("authToken");
  localStorage.removeItem("companyId");
  window.dispatchEvent(new Event("auth:expired"));
}

async function readJsonResponse(res) {
  const data = await res.json().catch(() => null);
  const unauthorized = res.status === 401;
  if (unauthorized) {
    handleUnauthorized();
  }
  return { data, unauthorized };
}

export async function postChat({ message, sessionId, signal }) {
  const url = `${API_BASE}/chat`;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, sessionId }),
      signal,
    });
    if (!res.ok) return { reply: null, error: `Request failed (${res.status})` };
    const data = await res.json().catch(() => null);
    return { reply: data?.reply || null, error: data?.reply ? null : "Empty reply" };
  } catch (err) {
    return { reply: null, error: "Unable to reach server." };
  }
}

export async function fetchBackendTools() {
  const url = `${API_BASE}/tools`;
  try {
    const res = await fetch(url);
    if (!res.ok) return [];
    const data = await res.json();
    return data.tools || [];
  } catch (err) {
    console.error("Failed to fetch tools", err);
    return [];
  }
}

export async function executeBackendTool(toolName, params, sessionId) {
  const url = `${API_BASE}/tool-execute`;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...getAuthHeaders() },
      body: JSON.stringify({ toolName, params, sessionId })
    });

    const { data, unauthorized } = await readJsonResponse(res);
    if (unauthorized) return { success: false, error: "Session expired. Please log in again." };
    if (!res.ok) return { success: false, error: `Tool execution error: ${res.status}` };
    return data;
  } catch (err) {
    console.error("Tool execution failed", err);
    return { success: false, error: "Network error during tool execution" };
  }
}

// --- VISITOR REGISTRATION HELPERS ---

const getCompanyId = () => localStorage.getItem("companyId") || "412";
const COMPANY_NAME = "cyberone";

function cleanMobile(m) {
  const s = String(m || "").trim().replace(/\D/g, "");
  return s.length === 12 && s.startsWith("91") ? s.substring(2) : s;
}

function formatCheckInDate(d) {
  const dt = d instanceof Date ? d : new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())} ${pad(dt.getHours())}:${pad(dt.getMinutes())}:${pad(dt.getSeconds())}`;
}

const getErrorMessage = (data, defaultMsg) => {
  if (typeof data?.message === "string") return data.message;
  if (typeof data?.message === "object") return JSON.stringify(data.message);
  if (data?.error) return typeof data.error === "string" ? data.error : JSON.stringify(data.error);
  return defaultMsg;
};

/**
 * Upload the captured visitor image using a fresh bearer token every call.
 */
export const uploadVisitorImage = async (blob) => {
  const fd = new FormData();
  fd.append("cover_image", blob, "visitor.jpg");

  try {
    const token = getStoredAuthToken();
    const r = await fetch(UPLOAD_PATH, {
      method: "POST",
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        Accept: "application/json",
      },
      body: fd,
    });

    const { data: d, unauthorized } = await readJsonResponse(r);
    if (unauthorized) {
      throw new Error("Session expired. Please log in again.");
    }
    if (r.ok && (d?.success || d?.status === "success" || d?.data?.file_path || d?.data?.s3_link || d?.s3_link)) {
      return d?.data?.file_path || d?.data?.s3_link || d?.file_path || d?.s3_link;
    }

    if (d?.message && (d.message.includes("existence") || d.message.includes("signature"))) {
      console.warn("UPLOAD SERVICE ERROR:", d.message);
      return "412/fallback_visitor.jpg";
    }

    throw new Error(getErrorMessage(d, "Upload failed"));
  } catch (err) {
    if (String(err?.message || "").includes("Session expired")) {
      throw err;
    }
    console.error("Upload process failed:", err);
    return "412/fallback_visitor.jpg";
  }
};

export const createVisitorEntry = async (s) => {
  const mobile = cleanMobile(s.visitor_mobile);
  const visitorImage = String(s.file_path || s.visitor_image || "").trim();
  if (!visitorImage) {
    throw new Error("Visitor image upload failed. Please try again.");
  }

  const form = new FormData();
  form.append("name", String(s.visitor_name || "").trim());
  form.append("mobile_number", mobile);
  form.append("visitor_image", visitorImage);
  form.append("coming_from", s.coming_from || (s.purpose === "Delivery" ? "Delivery" : "Guest"));

  const r = await fetch(resolveUrl(getVisitorBaseUrl(), "/visitor/entry"), {
    method: "POST",
    headers: { ...getAuthHeaders() },
    body: form
  });

  const { data: d, unauthorized } = await readJsonResponse(r);
  if (unauthorized) throw new Error("Session expired. Please log in again.");
  if (!r.ok) throw new Error(getErrorMessage(d, "Visitor entry failed"));
  return d.data?.visitor_id ?? d.visitor_id ?? d.data?.id;
};

export const addVisitorLog = async (s) => {
  const checkIn = formatCheckInDate(new Date());
  const purposeCategoryId = s.purpose === "Delivery" ? 2 : 1;
  const mobile = cleanMobile(s.visitor_mobile);

  const r = await fetch(resolveUrl(getVisitorBaseUrl(), "/visitor/log"), {
    method: "POST",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({
      visitor_id: s.visitor_id,
      visitor_count: 1,
      visitor_check_in: checkIn,
      is_always_allowed: 0,
      company_id: getCompanyId(),
      company_name: COMPANY_NAME,
      mobile_number: mobile,
      name: s.visitor_name,
      visitor_purpose_category_id: purposeCategoryId,
      visitor_coming_from: s.coming_from || (s.purpose === "Delivery" ? "Delivery" : "Guest"),
      member_details: s.member_details
    })
  });

  const { data: d, unauthorized } = await readJsonResponse(r);
  if (unauthorized) throw new Error("Session expired. Please log in again.");
  if (!r.ok || !d?.success) throw new Error(getErrorMessage(d, "Log failed"));

  const visitor_log_id = d?.data?.visitor_log_id ?? d?.visitor_log_id ?? d?.data?.id;
  const in_time = d?.data?.in_time ?? d?.data?.visitor_check_in ?? d?.in_time ?? checkIn;
  const user_id = d?.data?.user_id ?? d?.user_id ?? s.member_details?.[0]?.member_ids;

  return {
    visitor_log_id,
    in_time,
    user_id,
    purpose_category: d?.data?.purpose_category ?? d?.purpose_category ?? purposeCategoryId
  };
};

export const sendFcmNotification = async (s) => {
  const m = s.member_details?.[0] || {};
  const memberMobile = cleanMobile(m.mobile_number || m.member_mobile_number || "");
  const visitorMobile = cleanMobile(s.visitor_mobile);
  const purposeCategory = s.purpose_category ?? (s.purpose === "Delivery" ? 2 : 1);
  const inTime = s.visitor_check_in || formatCheckInDate(new Date());
  
  // Prefer the normalized member_id, fallback to user_id or member_ids
  const userId = s.user_id || m.member_id || m.member_ids || "";
  const memberId = m.member_id || m.member_ids || userId || "";

  const r = await fetch(resolveUrl(getVisitorBaseUrl(), "/visitor/sendFcmNotification"), {
    method: "POST",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({
      name: s.visitor_name,
      mobile: visitorMobile,
      purpose: "1",
      in_time: inTime,
      user_id: userId,
      member_id: memberId,
      visitor_count: 1,
      company_id: getCompanyId(),
      member_mobile_number: memberMobile,
      visitor_id: s.visitor_id,
      visitor_log_id: s.visitor_log_id,
      purpose_category: String(purposeCategory),
      self_check_in: "0"
    })
  });

  const { data: d, unauthorized } = await readJsonResponse(r);
  if (unauthorized) throw new Error("Session expired. Please log in again.");
  if (!r.ok) throw new Error(getErrorMessage(d, "FCM Notification failed"));
  return d;
};
