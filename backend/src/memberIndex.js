const Fuse = require("fuse.js");
const doubleMetaphone = require("talisman/phonetics/double-metaphone");

let memberMap = Object.create(null);
let phoneticMap = Object.create(null);
let fuse = null;
let allExpanded = [];

/**
 * Phonetic generator using Double Metaphone.
 */
function getPhoneticKey(s) {
  if (!s) return "";
  const [primary] = doubleMetaphone(s);
  return primary;
}

/**
 * Normalizes names by removing titles and special characters.
 */
function normalizeName(name) {
  if (name === null || name === undefined) return "";
  let cleaned = String(name);
  try {
    cleaned = cleaned.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
  } catch (err) {
    console.warn("Name normalization failed, using raw string:", err);
  }
  cleaned = cleaned.toLowerCase();
  while (true) {
    const next = cleaned.replace(/^\s*(?:mr|mrs|ms|miss|m\/s)\.?\s*/i, "");
    if (next === cleaned) break;
    cleaned = next;
  }
  cleaned = cleaned.replace(/[^\p{L}\p{N}\s]/gu, " ");
  cleaned = cleaned.replace(/\s+/g, " ").trim();
  return cleaned;
}

/**
 * Expands member records that contain multiple names separated by commas.
 */
function expandMembers(data) {
  const list = Array.isArray(data?.member_details) ? data.member_details : [];
  const expanded = [];
  for (const record of list) {
    // Normalize ID field name to member_id (singular) for the entire system
    const baseId = record?.member_ids || record?.member_id || record?.user_id || "";
    const normalizedRecord = { ...record, member_id: baseId };

    const name = record?.name;
    if (typeof name === "string" && name.includes(",")) {
      const parts = name.split(",").map((p) => p.trim()).filter(Boolean);
      for (const part of parts) {
        expanded.push({ ...normalizedRecord, searchName: part });
      }
    } else {
      expanded.push({ ...normalizedRecord, searchName: typeof name === "string" ? name : "" });
    }
  }
  return expanded;
}

/**
 * Builds the searchable index (Map, Phonetic, and Fuse.js).
 */
function buildIndex(expanded) {
  memberMap = Object.create(null);
  phoneticMap = Object.create(null);
  allExpanded = expanded;

  for (const record of expanded) {
    const fullKey = normalizeName(record?.searchName || "");
    if (fullKey) {
      if (!memberMap[fullKey]) memberMap[fullKey] = [];
      memberMap[fullKey].push(record);

      const pKey = getPhoneticKey(fullKey);
      if (pKey) {
        if (!phoneticMap[pKey]) phoneticMap[pKey] = [];
        phoneticMap[pKey].push(record);
      }
    }

    const tokens = fullKey ? fullKey.split(" ").filter(Boolean) : [];
    if (tokens[0]) {
      if (!memberMap[tokens[0]]) memberMap[tokens[0]] = [];
      memberMap[tokens[0]].push(record);
    }
    const last = tokens[tokens.length - 1];
    if (last && tokens.length > 1) {
      if (!memberMap[last]) memberMap[last] = [];
      memberMap[last].push(record);
    }
  }

  fuse = new Fuse(expanded, {
    keys: ["searchName"],
    threshold: 0.35, // Optimized for "Archna" matching "Archana"
    ignoreLocation: true,
    minMatchCharLength: 3,
    includeScore: true,
    distance: 100,
  });

  console.log(`[MemberIndex] Index built with ${expanded.length} entries.`);
  return { memberMap, phoneticMap, fuse };
}

/**
 * High-level search function used by the assistant.
 */
function findMember(userMessage) {
  const normalized = normalizeName(userMessage || "");
  if (!normalized) return { results: null, confidence: "none" };

  console.log(`[Search-Audit] Query: "${userMessage}" (Normalized: "${normalized}")`);

  // 1. Exact Match
  if (memberMap[normalized]) {
    console.log(`   Result: Exact match found for "${normalized}"`);
    return { results: memberMap[normalized], confidence: "exact" };
  }

  // 2. Multi-word Partial Match
  const words = normalized.split(" ").filter(Boolean);
  for (let n = Math.min(3, words.length); n >= 1; n -= 1) {
    for (let i = 0; i <= words.length - n; i += 1) {
      const key = words.slice(i, i + n).join(" ");
      if (memberMap[key]) {
        console.log(`   Result: Partial match found via key "${key}"`);
        return { results: memberMap[key], confidence: "partial" };
      }
    }
  }

  // 3. Phonetic Match
  const pKey = getPhoneticKey(normalized);
  if (pKey && phoneticMap[pKey]) {
    console.log(`   Result: Phonetic match found for key "${pKey}"`);
    return { results: phoneticMap[pKey], confidence: "phonetic" };
  }

  // 4. Fuzzy Match (Fuse.js)
  if (fuse) {
    const searched = fuse.search(userMessage || "", { limit: 3 });
    const filtered = searched.filter((r) => typeof r.score === "number" && r.score < 0.4);
    if (filtered.length) {
      const topMatch = filtered[0];
      const conf = topMatch.score < 0.2 ? "fuzzy_high" : "fuzzy_suggest";
      console.log(`   Result: Fuzzy match "${topMatch.item.searchName}" (Confidence: ${Math.round((1 - topMatch.score) * 100)}%)`);
      return { 
        results: filtered.map((r) => r.item), 
        confidence: conf 
      };
    }
  }

  console.log(`   Result: No match found.`);
  return { results: null, confidence: "none" };
}

/**
 * Robust ID lookup that handles single IDs, string IDs, and comma-separated lists.
 */
function findMemberById(id) {
  if (id === null || id === undefined) return null;
  
  const searchIdStr = String(id).trim();
  
  return allExpanded.find((m) => {
    // Check our normalized member_id field
    const mid = String(m.member_id || "").trim();
    if (mid === searchIdStr) return true;
    
    // Check if the search ID exists within a comma-separated list
    if (mid.includes(",")) {
      const idList = mid.split(",").map(i => i.trim());
      return idList.includes(searchIdStr);
    }
    
    // Legacy field check
    const legacyId = String(m.member_ids || "").trim();
    if (legacyId === searchIdStr) return true;
    if (legacyId.includes(",")) {
      const idList = legacyId.split(",").map(i => i.trim());
      return idList.includes(searchIdStr);
    }

    return false;
  }) || null;
}

module.exports = {
  normalizeName,
  expandMembers,
  buildIndex,
  findMember,
  findMemberById,
};
