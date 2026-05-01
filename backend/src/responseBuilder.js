const { GoogleGenerativeAI } = require("@google/generative-ai");

let genAI;
let model;

const llmCache = new Map();
const DEFAULT_TIMEOUT_MS = 2500;
const DEFAULT_CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_CACHE_ENTRIES = 500;

function getCacheKey(memberData, userMessage) {
  const id = memberData && memberData.member_ids != null ? String(memberData.member_ids) : "";
  const msg = String(userMessage || "").trim().toLowerCase();
  return `${id}::${msg}`;
}

function getFromCache(key) {
  const hit = llmCache.get(key);
  if (!hit) return null;
  if (hit.expiresAt <= Date.now()) {
    llmCache.delete(key);
    return null;
  }
  return hit.value;
}

function setCache(key, value, ttlMs) {
  if (!value) return;
  if (llmCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = llmCache.keys().next().value;
    if (oldestKey) llmCache.delete(oldestKey);
  }
  llmCache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

function initGemini() {
  if (!process.env.GEMINI_API_KEY) return;
  if (genAI && model) return;

  genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
  model = genAI.getGenerativeModel({
    model: process.env.GEMINI_MODEL || "gemini-2.5-flash",
    systemInstruction: `## IDENTITY
You are Priya, the CyberOne Assistant—a professional and friendly virtual concierge.

## RULES
- COURTEOUS: Use polite phrases like "Certainly," "Please," and "Thank you."
- VERIFICATION ONLY: Confirm resident existence using only the provided data.
- PRIVACY: NEVER reveal unit numbers, phone numbers, or emails.
- RESPONSE: Be concise but warm. Say "Certainly, the resident is verified" or "I'm sorry, I couldn't find that resident in our system."
- NO ROBOTIC BLUNTNESS: Be helpful and human-like.`,
    generationConfig: {
      maxOutputTokens: 300,
      temperature: 0.2,
    },
  });
}

async function getLLMResponse(memberData, userMessage) {
  initGemini();
  if (!model) return null;

  try {
    const timeoutMs = Number(process.env.GEMINI_TIMEOUT_MS) || DEFAULT_TIMEOUT_MS;
    const cacheTtlMs = Number(process.env.GEMINI_CACHE_TTL_MS) || DEFAULT_CACHE_TTL_MS;
    const cacheKey = getCacheKey(memberData, userMessage);

    const cached = getFromCache(cacheKey);
    if (cached) return cached;

    const prompt = `
      Member data: ${JSON.stringify(memberData)}
      User asked: "${userMessage}"
    `;

    const timeoutPromise = new Promise((resolve) => {
      setTimeout(() => resolve(null), timeoutMs);
    });

    const result = await Promise.race([model.generateContent(prompt), timeoutPromise]);
    if (!result) return null;

    const text = result.response.text().trim();
    setCache(cacheKey, text, cacheTtlMs);
    return text;
  } catch (error) {
    console.error("Gemini LLM Error:", error);
    return null;
  }
}

function formatSingleMember(member) {
  return `👤 Name: ${member.name}
    🏢 Unit: ${member.building_unit}`;
}

function buildResponse(findResult, userMessage, sessionState) {
  const results = findResult?.results;
  const confidence = findResult?.confidence;

  if (results && results.length > 6) {
    return `Too many results found (${results.length} members). 
    Please be more specific with the full name.`;
  }

  // If single result, we will handle LLM outside in serverApp.js to keep it async
  if ((confidence === "exact" || confidence === "partial" || confidence === "lastname" || confidence === "fuzzy_high") && results && results.length === 1) {
    return formatSingleMember(results[0]);
  }

  if ((confidence === "exact" || confidence === "partial" || confidence === "fuzzy_high") && results && results.length > 1) {
    sessionState.pendingList = results;
    const lines = results
      .map((m, idx) => `    ${idx + 1}️⃣ ${m.name} — Unit ${m.unit_id}`)
      .join("\n");
    return `Found ${results.length} members matching '${userMessage}':
${lines}
    Please reply with the number to see full details.`;
  }

  if (confidence === "lastname" && results && results.length > 1) {
    sessionState.pendingList = results;
    const lines = results
      .map((m, idx) => `    ${idx + 1}️⃣ ${m.name} — Unit ${m.unit_id}`)
      .join("\n");
    return `Found ${results.length} members with that surname:
${lines}
    Which one did you mean? Reply with a number.`;
  }

  if ((confidence === "fuzzy" || confidence === "fuzzy_suggest") && results && results.length) {
    sessionState.pendingList = results;
    const lines = results.map((m, idx) => `    ${idx + 1}️⃣ ${m.name} — Unit ${m.unit_id}`).join("\n");
    return `I couldn't find an exact match for '${userMessage}'. Did you mean:
${lines}
    Reply with a number or type the correct name.`;
  }

  return `Sorry, I couldn't find any member with that name.
    Please check the spelling or try the full name.`;
}

function handleNumberReply(number, sessionState) {
  if (!sessionState.pendingList) return "Please search for a member name first.";

  const idx = Number(number) - 1;
  const picked = sessionState.pendingList[idx];
  if (!picked) return "Please search for a member name first.";

  // We don't clear it here yet if we want to allow re-selection, 
  // but specification says clear it.
  sessionState.pendingList = null;
  return formatSingleMember(picked);
}

module.exports = {
  formatSingleMember,
  buildResponse,
  handleNumberReply,
  getLLMResponse,
};
