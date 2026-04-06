const Fuse = require("fuse.js");

let memberMap = Object.create(null);
let fuse = null;
let allExpanded = [];

function normalizeName(name) {
  if (name === null || name === undefined) return "";

  let cleaned = String(name);

  try {
    cleaned = cleaned.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
  } catch {
    // ignore normalize failures
  }

  cleaned = cleaned.toLowerCase();

  while (true) {
    const next = cleaned.replace(
      /^\s*(?:mr|mrs|ms|miss|m\/s)\.?\s*/i,
      ""
    );
    if (next === cleaned) break;
    cleaned = next;
  }

  cleaned = cleaned.replace(/[^\p{L}\p{N}\s]/gu, " ");
  cleaned = cleaned.replace(/\s+/g, " ").trim();
  return cleaned;
}

function expandMembers(data) {
  const list = Array.isArray(data?.member_details) ? data.member_details : [];
  const expanded = [];

  for (const record of list) {
    const name = record?.name;
    if (typeof name === "string" && name.includes(",")) {
      const parts = name.split(",").map((p) => p.trim()).filter(Boolean);
      for (const part of parts) {
        expanded.push({ ...record, searchName: part });
      }
    } else {
      expanded.push({ ...record, searchName: typeof name === "string" ? name : "" });
    }
  }

  return expanded;
}

function buildIndex(expanded) {
  memberMap = Object.create(null);
  allExpanded = expanded;

  for (const record of expanded) {
    const fullKey = normalizeName(record?.searchName || "");
    if (fullKey) {
      if (!memberMap[fullKey]) memberMap[fullKey] = [];
      memberMap[fullKey].push(record);
    }

    const tokens = fullKey ? fullKey.split(" ").filter(Boolean) : [];
    const first = tokens[0];
    const last = tokens.length ? tokens[tokens.length - 1] : null;

    if (first) {
      if (!memberMap[first]) memberMap[first] = [];
      memberMap[first].push(record);
    }
    if (last) {
      if (!memberMap[last]) memberMap[last] = [];
      memberMap[last].push(record);
    }
  }

  fuse = new Fuse(expanded, {
    keys: ["searchName"],
    threshold: 0.35,
    ignoreLocation: true,
    minMatchCharLength: 3,
    includeScore: true,
  });

  module.exports.memberMap = memberMap;
  module.exports.fuse = fuse;

  return { memberMap, fuse, normalizeName };
}

function findMember(userMessage) {
  const normalized = normalizeName(userMessage || "");

  if (normalized && memberMap[normalized]) {
    return { results: memberMap[normalized], confidence: "exact" };
  }

  const words = normalized ? normalized.split(" ").filter(Boolean) : [];

  for (let n = Math.min(3, words.length); n >= 1; n -= 1) {
    for (let i = 0; i <= words.length - n; i += 1) {
      const key = words.slice(i, i + n).join(" ");
      if (memberMap[key]) {
        return { results: memberMap[key], confidence: "partial" };
      }
    }
  }

  const lastWord = words.length ? words[words.length - 1] : "";
  if (lastWord && memberMap[lastWord]) {
    return { results: memberMap[lastWord], confidence: "lastname" };
  }

  if (fuse) {
    const searched = fuse.search(userMessage || "", { limit: 5 });
    const filtered = searched.filter((r) => typeof r.score === "number" && r.score < 0.4);
    if (filtered.length) {
      return { results: filtered.map((r) => r.item), confidence: "fuzzy" };
    }
  }

  return { results: null, confidence: "none" };
}

function findMemberById(id) {
  const numericId = Number(id);
  const found = allExpanded.find((m) => Number(m.member_ids) === numericId);
  return found || null;
}

module.exports = {
  normalizeName,
  expandMembers,
  buildIndex,
  findMember,
  findMemberById,
  memberMap,
  fuse,
};
