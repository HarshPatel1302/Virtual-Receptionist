const fs = require("fs");
const path = require("path");
const { expandMembers, buildIndex } = require("../domain/members/memberIndex.cjs");
const { getServiceToken } = require("./serviceAuth.cjs");

/**
 * Member-registry data layer.
 * --------------------------------------------------------------------------
 * The kiosk's resident roster lives in `next-app/data/member_details.json`
 * (curated, not pulled from any upstream API — confirmed by walking the
 * codebase: there is no `/api/members` endpoint anywhere in the society or
 * gate backends; see `scripts/test_external_apis.js`). This module owns:
 *
 *   1. Reading the JSON file from disk
 *   2. Caching the parsed roster in Redis with a TTL
 *   3. Auto-detecting file edits (mtime) so a re-deploy / file edit on the
 *      server picks up without anyone calling `/reload-data` manually
 *   4. Building the in-process Fuse.js search index
 *
 * Refresh semantics (in order, first hit wins):
 *
 *   forceReload === true OR env MEMBERS_FORCE_RELOAD=true
 *     → ignore Redis, read file, re-seed.
 *
 *   File mtime > cached mtime
 *     → file was edited after the cache was written, read file, re-seed.
 *
 *   Redis cache present and unexpired
 *     → use Redis (cheap path).
 *
 *   else
 *     → read file, seed Redis, build index.
 *
 *   else (no file either)
 *     → empty index. `/reload-data` POST is the manual escape hatch.
 *
 * Tunable env vars:
 *   MEMBERS_CACHE_TTL_SECONDS   default 86400 (24h). 0 = no expiry.
 *   MEMBERS_FORCE_RELOAD        default "false". "true" = ignore cache on boot.
 *   MEMBERS_REFRESH_INTERVAL_MS default 0 (off). Set e.g. 300000 (5 min) to
 *                               periodically re-evaluate the file vs cache
 *                               from the server (see app.js for wiring).
 */

const REDIS_MEMBER_KEY = "registry:members:final";
const REDIS_MEMBER_MTIME_KEY = "registry:members:final:mtime";
const REDIS_MEMBER_FETCHED_AT_KEY = "registry:members:final:fetchedAt";

const DEFAULT_MEMBER_DATA_PATH = path.join(__dirname, "..", "..", "..", "data", "member_details.json");

const DEFAULT_TTL_SECONDS = 86400; // 24 hours

/**
 * Pull the resident roster from an upstream HTTP endpoint and normalise
 * the shape to `{ member_details: [...] }` that the Fuse index expects.
 *
 * Configuration via env:
 *   MEMBERS_UPSTREAM_URL     — full URL (required to enable upstream mode)
 *   MEMBERS_UPSTREAM_TOKEN   — bearer token (optional)
 *   MEMBERS_UPSTREAM_METHOD  — GET (default) or POST
 *   MEMBERS_UPSTREAM_BODY    — request body for POST (JSON string)
 *   MEMBERS_UPSTREAM_TIMEOUT_MS — fetch timeout (default 15000)
 *
 * Shape tolerance: accepts any of the following payloads:
 *   { member_details: [...] }              (preferred — already canonical)
 *   { data: { member_details: [...] } }
 *   { data: [...] }
 *   { members: [...] }
 *   [...]
 *
 * Throws on network failure, non-2xx, or unrecognised shape so the caller
 * can fall back to file/Redis cleanly.
 */
async function fetchMembersFromUpstream() {
  const url = process.env.MEMBERS_UPSTREAM_URL;
  if (!url) return null; // upstream mode disabled

  const method = (process.env.MEMBERS_UPSTREAM_METHOD || "GET").toUpperCase();
  // Token resolution order:
  //   1. MEMBERS_UPSTREAM_TOKEN env var (explicit override — useful for tests
  //      or if a real service token is provisioned by the upstream team).
  //   2. Otherwise: same kiosk login token the frontend uses, obtained on
  //      demand via serviceAuth (KIOSK_AUTH_USER + KIOSK_AUTH_PASS in env,
  //      cached, auto-renewed). This is the natural mirror of the existing
  //      "user logs in → JWT used as bearer downstream" pattern.
  let token = process.env.MEMBERS_UPSTREAM_TOKEN || "";
  if (!token) {
    try {
      token = await getServiceToken();
    } catch (err) {
      console.warn(`[MemberRegistry] No upstream token available (service auth failed): ${err.message}`);
      // Continue without a token — some upstreams allow unauthenticated GETs;
      // if the upstream rejects with 401, we'll fall through to the file/Redis path.
    }
  }
  const body = process.env.MEMBERS_UPSTREAM_BODY || null;
  const timeoutMs = parseInt(process.env.MEMBERS_UPSTREAM_TIMEOUT_MS || "15000", 10);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const headers = { Accept: "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (method !== "GET" && body) headers["Content-Type"] = "application/json";

    console.log(`[MemberRegistry] Fetching members from upstream: ${method} ${url}`);
    const res = await fetch(url, {
      method,
      headers,
      body: method !== "GET" && body ? body : undefined,
      signal: controller.signal,
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      throw new Error(`upstream returned ${res.status}: ${txt.slice(0, 200)}`);
    }
    const json = await res.json();

    // Normalise to { member_details: [...] }
    const normalised = normaliseRosterShape(json);
    if (!normalised) {
      throw new Error(`upstream payload shape not recognised. Top-level keys: ${Object.keys(json || {}).join(",")}`);
    }
    console.log(`[MemberRegistry] Upstream returned ${normalised.member_details.length} members.`);
    return normalised;
  } finally {
    clearTimeout(timer);
  }
}

function normaliseRosterShape(json) {
  if (!json) return null;
  if (Array.isArray(json?.member_details)) return { member_details: json.member_details };
  if (Array.isArray(json?.data?.member_details)) return { member_details: json.data.member_details };
  if (Array.isArray(json?.data)) return { member_details: json.data };
  if (Array.isArray(json?.members)) return { member_details: json.members };
  if (Array.isArray(json)) return { member_details: json };
  return null;
}

function getCacheTtlSeconds() {
  const raw = process.env.MEMBERS_CACHE_TTL_SECONDS;
  if (raw == null || raw === "") return DEFAULT_TTL_SECONDS;
  const n = parseInt(raw, 10);
  return Number.isFinite(n) && n >= 0 ? n : DEFAULT_TTL_SECONDS;
}

function envForceReload() {
  return String(process.env.MEMBERS_FORCE_RELOAD || "").toLowerCase() === "true";
}

/**
 * Read mtime of the on-disk member file (ms since epoch). Returns null if
 * the file is missing or unreadable.
 */
async function statFileMtimeMs(memberDataPath) {
  try {
    if (!fs.existsSync(memberDataPath)) return null;
    const s = await fs.promises.stat(memberDataPath);
    return s.mtimeMs;
  } catch (err) {
    console.warn("[MemberRegistry] stat failed:", err.message);
    return null;
  }
}

/**
 * Write the parsed roster + its source-file mtime to Redis. The TTL prevents
 * indefinite stale data; the mtime stamp lets future readers detect a file
 * edit without re-reading the JSON.
 */
async function syncMembersToRedis(sessionStore, data, fileMtimeMs = null) {
  if (!sessionStore?.isConnected) return;
  try {
    const ttl = getCacheTtlSeconds();
    const json = JSON.stringify(data);
    if (ttl > 0) {
      // setEx(key, ttlSeconds, value)
      await sessionStore.client.setEx(REDIS_MEMBER_KEY, ttl, json);
    } else {
      await sessionStore.client.set(REDIS_MEMBER_KEY, json);
    }
    if (fileMtimeMs != null) {
      if (ttl > 0) {
        await sessionStore.client.setEx(REDIS_MEMBER_MTIME_KEY, ttl, String(fileMtimeMs));
      } else {
        await sessionStore.client.set(REDIS_MEMBER_MTIME_KEY, String(fileMtimeMs));
      }
    }
    const count = data?.member_details?.length || 0;
    console.log(`[RedisSync] Seeded ${count} members (TTL=${ttl}s, mtime=${fileMtimeMs ?? "n/a"}).`);
  } catch (err) {
    console.error("[RedisSync] Failed to seed Redis:", err.message);
  }
}

/**
 * Drop the Redis cache (both data + mtime keys). Returns the number of keys
 * actually removed (0–2).
 */
async function clearMemberCache(sessionStore) {
  if (!sessionStore?.isConnected) return 0;
  try {
    const removed = await sessionStore.client.del([REDIS_MEMBER_KEY, REDIS_MEMBER_MTIME_KEY]);
    console.log(`[MemberRegistry] Cleared ${removed} Redis member key(s).`);
    return removed;
  } catch (err) {
    console.error("[MemberRegistry] Failed to clear Redis member cache:", err.message);
    return 0;
  }
}

/**
 * Reload + index member data. Tries Redis first (subject to mtime check),
 * then file, then `options.data` for tests.
 *
 * options:
 *   memberDataPath           override path to JSON
 *   data                     pre-loaded data (tests)
 *   forceReloadFromFile      bypass Redis, read file
 *
 * Returns the count of expanded searchable entries.
 */
async function reloadMemberData(sessionStore, options = {}) {
  const memberDataPath = options.memberDataPath || DEFAULT_MEMBER_DATA_PATH;
  const force = options.forceReloadFromFile === true || envForceReload();
  const fileMtimeMs = await statFileMtimeMs(memberDataPath);
  const upstreamUrl = process.env.MEMBERS_UPSTREAM_URL;

  let data = null;
  let source = null;

  // ---- Upstream HTTP fetch (preferred when configured) ---------------------
  // If MEMBERS_UPSTREAM_URL is set, the API is treated as the source of
  // truth. We fetch on every reload (including the periodic interval), so
  // edits in the upstream system propagate without a manual seed step.
  // Failure here falls through to Redis cache (last-known-good).
  if (upstreamUrl) {
    try {
      const fetched = await fetchMembersFromUpstream();
      if (fetched) {
        data = fetched;
        source = "upstream";
        // Persist last-known-good in Redis so we can serve from cache
        // when upstream is briefly down or rate-limited.
        await syncMembersToRedis(sessionStore, data, null);
        if (sessionStore?.isConnected) {
          try {
            await sessionStore.client.set(REDIS_MEMBER_FETCHED_AT_KEY, String(Date.now()));
          } catch {}
        }
      }
    } catch (err) {
      console.warn(`[MemberRegistry] Upstream fetch failed, falling back: ${err.message}`);
      // fall through to Redis / file
    }
  }

  // ---- Redis lookup with mtime check ---------------------------------------
  if (!data && !force && sessionStore?.isConnected) {
    try {
      // If file exists and is newer than what's in Redis, prefer the file
      // — this is what gives us "edit JSON on server → next reload picks
      // it up" without touching the cache manually.
      let fileIsFresher = false;
      if (fileMtimeMs != null) {
        const cachedMtimeRaw = await sessionStore.client.get(REDIS_MEMBER_MTIME_KEY);
        const cachedMtime = cachedMtimeRaw ? parseFloat(cachedMtimeRaw) : null;
        if (cachedMtime == null || fileMtimeMs > cachedMtime) {
          fileIsFresher = true;
          console.log(`[MemberRegistry] File mtime ${fileMtimeMs} > cached ${cachedMtime ?? "n/a"} — will re-read file.`);
        }
      }
      if (!fileIsFresher) {
        const cached = await sessionStore.client.get(REDIS_MEMBER_KEY);
        if (cached) {
          console.log("[MemberRegistry] Loading members from Redis (cache hit).");
          data = JSON.parse(cached);
          source = "redis";
        }
      }
    } catch (err) {
      console.warn("[MemberRegistry] Redis lookup failed, falling back:", err.message);
    }
  } else if (force) {
    console.log("[MemberRegistry] forceReload=true — bypassing Redis cache.");
  }

  // ---- Fall back to options.data (tests) -----------------------------------
  if (!data && options.data && !options.forceReloadFromFile) {
    data = options.data;
    source = "options";
  }

  // ---- Fall back to JSON file ----------------------------------------------
  if (!data && fs.existsSync(memberDataPath)) {
    try {
      console.log(`[MemberRegistry] Reading baseline from ${memberDataPath}`);
      const content = await fs.promises.readFile(memberDataPath, "utf8");
      data = JSON.parse(content);
      source = "file";
      // Re-seed Redis with the freshly-read data + the file's current mtime.
      await syncMembersToRedis(sessionStore, data, fileMtimeMs);
    } catch (err) {
      console.error("[MemberRegistry] Failed to parse baseline file:", err);
    }
  }

  if (!data) {
    console.warn("[MemberRegistry] No baseline file or Redis cache found. Waiting for Admin API.");
  }

  const finalData = data || { member_details: [] };
  const expanded = expandMembers(finalData);
  buildIndex(expanded);
  console.log(`[MemberIndex] Index built with ${expanded.length} entries (source=${source ?? "none"}).`);
  return expanded.length;
}

module.exports = {
  REDIS_MEMBER_KEY,
  REDIS_MEMBER_MTIME_KEY,
  REDIS_MEMBER_FETCHED_AT_KEY,
  DEFAULT_MEMBER_DATA_PATH,
  syncMembersToRedis,
  reloadMemberData,
  clearMemberCache,
  fetchMembersFromUpstream,
  normaliseRosterShape,
  getCacheTtlSeconds,
};
