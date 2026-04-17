const API_BASE = ""; // Relative to trigger Vite proxy (chat, tools)

function getVisitorUrl(pathname) {
  const baseUrl = localStorage.getItem('visitorBaseUrl') || "https://stggateapi.cubeone.in/api";
  return new URL(String(pathname).replace(/^\//, ""), baseUrl.replace(/\/+$/, "") + "/").toString();
}

function getAuthHeaders() {
  const token = localStorage.getItem("authToken");
  return token ? { "Authorization": `Bearer ${token}` } : {};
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
    if (!res.ok) return { success: false, error: `Tool execution error: ${res.status}` };
    return await res.json();
  } catch (err) {
    console.error("Tool execution failed", err);
    return { success: false, error: "Network error during tool execution" };
  }
}

// --- VISITOR REGISTRATION HELPERS ---

const COMPANY_ID = 8196;
const COMPANY_NAME = "cyberone";

function formatCheckInDate(d) {
  const dt = d instanceof Date ? d : new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())} ${pad(dt.getHours())}:${pad(dt.getMinutes())}:${pad(dt.getSeconds())}`;
}

const getErrorMessage = (data, defaultMsg) => {
    if (typeof data?.message === 'string') return data.message;
    if (typeof data?.message === 'object') return JSON.stringify(data.message);
    if (data?.error) return typeof data.error === 'string' ? data.error : JSON.stringify(data.error);
    return defaultMsg;
};

export const uploadVisitorImage = async (file) => {
  const fd = new FormData();
  fd.append("company_id", String(COMPANY_ID));
  fd.append("file", file);
  
  const r = await fetch(getVisitorUrl("/visitor/uploadFile"), { 
    method: "POST", 
    headers: { ...getAuthHeaders() }, 
    body: fd 
  });
  const d = await r.json(); 
  if (!r.ok || !d.success) throw new Error(getErrorMessage(d, "Upload failed"));
  return d.data.file_path;
};

export const createVisitorEntry = async (s) => {
  const mobile = String(s.visitor_mobile || "").trim();
  const r = await fetch(getVisitorUrl("/visitor/entry"), {
    method: "POST", 
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({ 
      mobile_number: mobile,
      name: s.visitor_name, 
      visitor_image: s.file_path, 
      coming_from: s.coming_from || (s.purpose === "Delivery" ? "Delivery" : "Guest")
    })
  });
  const d = await r.json(); 
  if (!r.ok) throw new Error(getErrorMessage(d, "Visitor entry failed"));
  return d.data?.visitor_id ?? d.visitor_id ?? d.data?.id;
};

export const addVisitorLog = async (s) => {
  const checkIn = formatCheckInDate(new Date());
  const purposeCategoryId = s.purpose === "Delivery" ? 2 : 1;
  const mobile = String(s.visitor_mobile || "").trim();

  const r = await fetch(getVisitorUrl("/visitor/log"), {
    method: "POST",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({
      visitor_id: s.visitor_id,
      visitor_count: 1,
      visitor_check_in: checkIn,
      is_always_allowed: 0,
      company_id: COMPANY_ID,
      company_name: COMPANY_NAME,
      mobile_number: mobile,
      name: s.visitor_name,
      visitor_purpose_category_id: purposeCategoryId,
      visitor_coming_from: s.coming_from || (s.purpose === "Delivery" ? "Delivery" : "Guest"),
      member_details: s.member_details
    })
  });

  const d = await r.json();
  if (!r.ok || !d.success) throw new Error(getErrorMessage(d, "Log failed"));
  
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
  const memberMobile = String(s.member_details?.[0]?.mobile_number ?? s.member_details?.[0]?.member_mobile_number ?? "").trim();
  const visitorMobile = String(s.visitor_mobile || "").trim();
  const purposeCategory = s.purpose_category ?? (s.purpose === "Delivery" ? 2 : 1);
  const inTime = s.visitor_check_in || formatCheckInDate(new Date());
  const userId = s.user_id ?? s.member_details?.[0]?.member_ids ?? "";
  const memberId = s.member_details?.[0]?.member_ids ?? userId ?? "";

  const r = await fetch(getVisitorUrl("/visitor/sendFcmNotification"), {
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
      company_id: COMPANY_ID,
      member_mobile_number: memberMobile,
      visitor_id: s.visitor_id,
      visitor_log_id: s.visitor_log_id,
      purpose_category: String(purposeCategory),
      self_check_in: "0"
    })
  });
  const d = await r.json();
  if (!r.ok) throw new Error(getErrorMessage(d, "FCM Notification failed"));
  return d;
};
