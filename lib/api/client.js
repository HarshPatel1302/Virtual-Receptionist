/**
 * Shared HTTP client helpers: base URLs, auth headers, JSON parsing,
 * unauthorized handling.
 *
 * No business logic lives here.
 */

export const API_BASE = process.env.NEXT_PUBLIC_API_BASE || "";
/**
 * Meet-service cover upload URL (`multipart/form-data`, field `cover_image`).
 * Defaults to same-origin proxy (`POST /api/meet-service/upload-cover`) so the
 * multipart body matches curl/Postman (undici → upstream).
 *
 * Set `NEXT_PUBLIC_VISITOR_COVER_UPLOAD_URL` only when forcing browser-direct uploads (needs upstream CORS).
 */
export function getVisitorCoverUploadUrl() {
  const direct = String(process.env.NEXT_PUBLIC_VISITOR_COVER_UPLOAD_URL || "").trim();
  if (direct) return direct;

  const base = String(process.env.NEXT_PUBLIC_API_BASE || "").replace(/\/+$/, "");
  if (!base) return "/api/meet-service/upload-cover";
  return `${base}/api/meet-service/upload-cover`;
}

export const COMPANY_NAME = "cyberone";

export function getStoredAuthToken() {
  return localStorage.getItem("authToken") || "";
}

export function getCompanyId() {
  return localStorage.getItem("companyId") || "412";
}

export function getAuthHeaders() {
  const token = getStoredAuthToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export function getVisitorBaseUrl() {
  const fromEnv = process.env.NEXT_PUBLIC_VISITOR_API_BASE;
  if (fromEnv) return String(fromEnv).replace(/\/+$/, "");
  const stored = localStorage.getItem("visitorBaseUrl");
  if (process.env.NODE_ENV !== "production" && stored === "/api") return "/visitor-api";
  return (stored || "/visitor-api").replace(/\/+$/, "");
}

export function resolveUrl(baseUrl, pathname) {
  const trimmedBase = String(baseUrl || "").replace(/\/+$/, "");
  const cleanPath = String(pathname || "").replace(/^\/+/, "");

  if (!trimmedBase) return `/${cleanPath}`;
  if (trimmedBase.startsWith("/")) {
    return `${trimmedBase}/${cleanPath}`;
  }

  return new URL(cleanPath, `${trimmedBase}/`).toString();
}

export function handleUnauthorized() {
  localStorage.removeItem("authToken");
  localStorage.removeItem("companyId");
  window.dispatchEvent(new Event("auth:expired"));
}

export async function readJsonResponse(res) {
  const data = await res.json().catch(() => null);
  const unauthorized = res.status === 401;
  if (unauthorized) {
    handleUnauthorized();
  }
  return { data, unauthorized };
}

export function getErrorMessage(data, defaultMsg) {
  if (typeof data?.message === "string") return data.message;
  if (typeof data?.message === "object") return JSON.stringify(data.message);
  if (data?.error) return typeof data.error === "string" ? data.error : JSON.stringify(data.error);
  return defaultMsg;
}

export function cleanMobile(m) {
  const s = String(m || "").trim().replace(/\D/g, "");
  return s.length === 12 && s.startsWith("91") ? s.substring(2) : s;
}

export function formatCheckInDate(d) {
  const dt = d instanceof Date ? d : new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())} ${pad(dt.getHours())}:${pad(dt.getMinutes())}:${pad(dt.getSeconds())}`;
}
