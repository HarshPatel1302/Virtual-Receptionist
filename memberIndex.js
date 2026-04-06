const Fuse = require("fuse.js");

let memberMap = Object.create(null);
let phoneticMap = Object.create(null);
let fuse = null;
let allExpanded = [];

function soundex(s) {
  const a = String(s).toLowerCase().split("");
  const f = a.shift();
  const r = [];
  const m = {
    a: "", e: "", i: "", o: "", u: "", y: "", h: "", w: "",
    b: 1, f: 1, p: 1, v: 1,
    c: 2, g: 2, j: 2, k: 2, q: 2, s: 2, x: 2, z: 2,
    d: 3, t: 3,
    l: 4,
    m: 5, n: 5,
    r: 6,
  };

  for (const c of a) {
    const v = m[c];
    if (v && v !== r[r.length - 1]) r.push(v);
  }

  return (f + r.join("").padEnd(3, "0")).substring(0, 4).toUpperCase();
}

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
  phoneticMap = Object.create(null);
  allExpanded = expanded;

  for (const record of expanded) {
    const fullKey = normalizeName(record?.searchName || "");
    if (fullKey) {
      if (!memberMap[fullKey]) memberMap[fullKey] = [];
      memberMap[fullKey].push(record);

      // Index by Soundex for phonetic matching
      const pKey = soundex(fullKey);
      if (!phoneticMap[pKey]) phoneticMap[pKey] = [];
      phoneticMap[pKey].push(record);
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
    threshold: 0.45,
    ignoreLocation: true,
    minMatchCharLength: 3,
    includeScore: true,
    distance: 100,
  });

  module.exports.memberMap = memberMap;
  module.exports.phoneticMap = phoneticMap;
  module.exports.fuse = fuse;

  return { memberMap, phoneticMap, fuse, normalizeName };
}

function findMember(userMessage) {
  const normalized = normalizeName(userMessage || "");

  // 1. Exact Match
  if (normalized && memberMap[normalized]) {
    return { results: memberMap[normalized], confidence: "exact" };
  }

  // 2. Multi-word Partial Match
  const words = normalized ? normalized.split(" ").filter(Boolean) : [];
  for (let n = Math.min(3, words.length); n >= 1; n -= 1) {
    for (let i = 0; i <= words.length - n; i += 1) {
      const key = words.slice(i, i + n).join(" ");
      if (memberMap[key]) {
        return { results: memberMap[key], confidence: "partial" };
      }
    }
  }

  // 3. Last Name Match
  const lastWord = words.length ? words[words.length - 1] : "";
  if (lastWord && memberMap[lastWord]) {
    return { results: memberMap[lastWord], confidence: "lastname" };
  }

  // 4. Phonetic Match (Handle similar sounding mis-recognitions like Scape/Scan)
  if (normalized) {
    const pKey = soundex(normalized);
    if (phoneticMap[pKey]) {
      return { results: phoneticMap[pKey], confidence: "phonetic" };
    }
  }

  // 5. Fuzzy Match (Fuse.js)
  if (fuse) {
    const searched = fuse.search(userMessage || "", { limit: 5 });
    const filtered = searched.filter((r) => typeof r.score === "number" && r.score < 0.5);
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
