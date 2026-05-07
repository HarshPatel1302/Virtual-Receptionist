/**
 * serviceAuth.js — backend "service-account" login + token cache.
 *
 * Why this exists:
 *   The upstream society API (`societybackend.cubeone.in`) protects every
 *   data endpoint behind a Bearer JWT obtained via POST /api/login. The
 *   kiosk's frontend already does this when a user signs in, and that same
 *   token is used as the bearer for downstream proxy calls.
 *
 *   But background jobs on the BACKEND — chiefly the periodic member-roster
 *   refresh — run with no user in the loop. They still need a valid bearer.
 *   Rather than introduce a separate "service token" that has to be rotated
 *   manually, we mirror the existing pattern: store the same kiosk creds in
 *   env, log in on demand, cache the resulting JWT, and auto-renew it.
 *
 * Token lifecycle:
 *   1. First call → POST /api/login with KIOSK_AUTH_USER + KIOSK_AUTH_PASS
 *      and stash the returned `data.access_token`.
 *   2. Decode the JWT's `exp` claim. Cache the token in memory until
 *      RENEW_BEFORE_MS prior to expiry.
 *   3. Subsequent calls within the validity window → return cached token.
 *   4. Past the renewal window → re-login. If login fails, fall back to
 *      the most recently cached token (better stale than nothing).
 *
 * Env vars consumed:
 *   AUTH_BASE             default https://societybackend.cubeone.in/api
 *   KIOSK_AUTH_USER       required to enable service auth
 *   KIOSK_AUTH_PASS       required to enable service auth
 *   AUTH_RENEW_BEFORE_MS  default 300_000 (5 min)
 */

const DEFAULT_AUTH_BASE = "https://societybackend.cubeone.in/api";
const DEFAULT_RENEW_BEFORE_MS = 5 * 60 * 1000;

let cachedToken = null;
let cachedExpiryMs = 0;
let inflight = null; // de-dupe concurrent login attempts

function decodeJwtExpMs(jwt) {
  try {
    const payload = jwt.split(".")[1];
    if (!payload) return null;
    // base64url → base64
    const b64 = payload.replace(/-/g, "+").replace(/_/g, "/").padEnd(payload.length + ((4 - (payload.length % 4)) % 4), "=");
    const json = JSON.parse(Buffer.from(b64, "base64").toString("utf8"));
    if (typeof json.exp !== "number") return null;
    return json.exp * 1000; // exp is seconds since epoch
  } catch {
    return null;
  }
}

async function performLogin() {
  const user = process.env.KIOSK_AUTH_USER || "";
  const pass = process.env.KIOSK_AUTH_PASS || "";
  if (!user || !pass) {
    throw new Error("KIOSK_AUTH_USER and KIOSK_AUTH_PASS must be set to enable service auth");
  }
  const base = (process.env.AUTH_BASE || DEFAULT_AUTH_BASE).replace(/\/+$/, "");
  const url = `${base}/login`;

  console.log(`[ServiceAuth] Logging in as ${user} → ${url}`);
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: user, password: pass }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`service login failed: ${res.status} ${text.slice(0, 200)}`);
  }
  const json = await res.json();
  // Same shape we observed in the test script: { data: { access_token: ... }}
  const token = json?.data?.access_token || json?.token || null;
  if (!token) {
    throw new Error("service login: no access_token in response");
  }
  const expMs = decodeJwtExpMs(token) || Date.now() + 23 * 60 * 60 * 1000; // fallback 23h
  cachedToken = token;
  cachedExpiryMs = expMs;
  console.log(`[ServiceAuth] Token cached. Expires at ${new Date(expMs).toISOString()}`);
  return token;
}

/**
 * Returns a valid bearer token for upstream calls. Uses the in-memory
 * cache when fresh; otherwise re-logs in. Concurrent callers share a
 * single in-flight login (no thundering herd).
 */
async function getServiceToken() {
  const renewBefore = parseInt(process.env.AUTH_RENEW_BEFORE_MS || `${DEFAULT_RENEW_BEFORE_MS}`, 10);
  const now = Date.now();

  if (cachedToken && cachedExpiryMs > now + renewBefore) {
    return cachedToken;
  }
  if (inflight) {
    return inflight;
  }
  inflight = (async () => {
    try {
      return await performLogin();
    } catch (err) {
      // If we have any cached token (even past renew window), prefer
      // that over a hard failure — upstream may still accept it for a
      // few more minutes.
      if (cachedToken && cachedExpiryMs > now) {
        console.warn(`[ServiceAuth] Re-login failed, returning stale-but-not-expired cached token: ${err.message}`);
        return cachedToken;
      }
      throw err;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/** Test/ops helper: clear the cache so the next call re-logs in. */
function clearServiceTokenCache() {
  cachedToken = null;
  cachedExpiryMs = 0;
}

module.exports = {
  getServiceToken,
  clearServiceTokenCache,
  decodeJwtExpMs, // exported for tests
};
