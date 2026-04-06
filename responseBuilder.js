const { GoogleGenerativeAI } = require("@google/generative-ai");

let genAI;
let model;

function initGemini() {
  if (!process.env.GEMINI_API_KEY) return;
  if (genAI && model) return;

  genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
  model = genAI.getGenerativeModel({
    model: "gemini-1.5-flash",
    systemInstruction: `You are a professional Gate Security Assistant 
        for a housing society. Use the provided member data 
        ONLY to verify if a resident exists for the visitor. 
        Never say "Here are the member details." 
        Instead, say "Resident verified" or "I am confirming the resident." 
        Never reveal phone numbers or emails to the visitor. 
        Be concise and polite.`,
  });
}

async function getLLMResponse(memberData, userMessage) {
  initGemini();
  if (!model) return null;

  try {
    const prompt = `
      Member data: ${JSON.stringify(memberData)}
      User asked: "${userMessage}"
    `;

    const result = await model.generateContent(prompt);
    return result.response.text().trim();
  } catch (error) {
    console.error("Gemini LLM Error:", error);
    return null;
  }
}

function formatSingleMember(member) {
  return `👤 Name: ${member.name}
    🏢 Unit: ${member.building_unit}
    📧 Email: ${member.email || "Not available"}
    📱 Mobile: ${member.mobile_number}
    🆔 Member ID: ${member.member_ids}`;
}

function buildResponse(findResult, userMessage, sessionState) {
  const results = findResult?.results;
  const confidence = findResult?.confidence;

  if (results && results.length > 6) {
    return `Too many results found (${results.length} members). 
    Please be more specific with the full name.`;
  }

  // If single result, we will handle LLM outside in serverApp.js to keep it async
  if ((confidence === "exact" || confidence === "partial" || confidence === "lastname") && results && results.length === 1) {
    return formatSingleMember(results[0]);
  }

  if ((confidence === "exact" || confidence === "partial") && results && results.length > 1) {
    sessionState.pendingList = results;
    const lines = results
      .map((m, idx) => `    ${idx + 1}️⃣ ${m.name} — Unit ${m.unit_id}, ID ${m.member_ids}`)
      .join("\n");
    return `Found ${results.length} members matching '${userMessage}':
${lines}
    Please reply with the number to see full details.`;
  }

  if (confidence === "lastname" && results && results.length > 1) {
    sessionState.pendingList = results;
    const lines = results
      .map((m, idx) => `    ${idx + 1}️⃣ ${m.name} — Unit ${m.unit_id}, ID ${m.member_ids}`)
      .join("\n");
    return `Found ${results.length} members with that surname:
${lines}
    Which one did you mean? Reply with a number.`;
  }

  if (confidence === "fuzzy" && results && results.length) {
    sessionState.pendingList = results;
    const lines = results.map((m, idx) => `    ${idx + 1}️⃣ ${m.name} — Unit ${m.unit_id}`).join("\n");
    return `I couldn't find an exact match. Did you mean:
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
