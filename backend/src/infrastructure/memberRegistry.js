const fs = require("fs");
const path = require("path");
const { expandMembers, buildIndex } = require("../domain/members/memberIndex");

const REDIS_MEMBER_KEY = "registry:members:final";

/**
 * Default JSON baseline path. Resolves to `backend/src/member_details.json`
 * (preserved from the original serverApp behavior).
 */
const DEFAULT_MEMBER_DATA_PATH = path.join(__dirname, "..", "member_details.json");

/**
 * Synchronizes member data from JSON to Redis (Stationary Seeding).
 */
async function syncMembersToRedis(sessionStore, data) {
  if (!sessionStore?.isConnected) return;
  try {
    console.log(`[RedisSync] Seeding ${data?.member_details?.length || 0} members to Redis...`);
    await sessionStore.client.set(REDIS_MEMBER_KEY, JSON.stringify(data));
    console.log("[RedisSync] Seeding complete.");
  } catch (err) {
    console.error("[RedisSync] Failed to seed Redis:", err.message);
  }
}

/**
 * Reload + index member data. Tries Redis first, falls back to baseline JSON
 * (or to `options.data` if supplied for tests).
 */
async function reloadMemberData(sessionStore, options = {}) {
  const memberDataPath = options.memberDataPath || DEFAULT_MEMBER_DATA_PATH;
  let data;

  if (sessionStore?.isConnected) {
    try {
      const cached = await sessionStore.client.get(REDIS_MEMBER_KEY);
      if (cached) {
        console.log("[MemberRegistry] Loading stationary data from Redis.");
        data = JSON.parse(cached);
      }
    } catch (err) {
      console.warn("[MemberRegistry] Redis lookup failed, falling back:", err.message);
    }
  }

  if (!data) {
    if (options.data && !options.forceReloadFromFile) {
      data = options.data;
    } else if (fs.existsSync(memberDataPath)) {
      try {
        console.log(`[MemberRegistry] Reading baseline from ${memberDataPath}`);
        const content = await fs.promises.readFile(memberDataPath, "utf8");
        data = JSON.parse(content);
        await syncMembersToRedis(sessionStore, data);
      } catch (err) {
        console.error("[MemberRegistry] Failed to parse baseline file:", err);
      }
    } else {
      console.warn("[MemberRegistry] No baseline file or Redis cache found. Waiting for Admin API.");
    }
  }

  const finalData = data || { member_details: [] };
  const expanded = expandMembers(finalData);
  buildIndex(expanded);
  return expanded.length;
}

module.exports = {
  REDIS_MEMBER_KEY,
  DEFAULT_MEMBER_DATA_PATH,
  syncMembersToRedis,
  reloadMemberData,
};
