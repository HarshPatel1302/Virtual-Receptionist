import { API_BASE, getAuthHeaders, readJsonResponse } from "./client";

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
      body: JSON.stringify({ toolName, params, sessionId }),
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
