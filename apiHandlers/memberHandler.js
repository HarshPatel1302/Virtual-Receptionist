const { findMember } = require("../memberIndex");
const { buildResponse } = require("../responseBuilder");

function memberToJsonRecord(member) {
  if (!member || typeof member !== "object") return {};
  
  // Return only non-sensitive fields needed for the visitor registration flow
  return {
    name: member.name,
    unit_id: member.unit_id,
    member_ids: member.member_ids,
    building_unit: member.building_unit
  };
}

function asJsonMessage(payload) {
  return JSON.stringify(payload, null, 2);
}

async function handleFindMember(params, session) {
  // params.name comes from Gemini tool_call
  const { name } = params;

  if (!name || name.length < 3) {
    return {
      success: false,
      message: `Please provide at least 3 characters 
                of the member name.`,
    };
  }

  const findResult = findMember(name);

  if (!findResult.results) {
    return {
      success: false,
      message: `No member found with name "${name}". 
                Please try a different name.`,
    };
  }

  // Single result
  if (findResult.results.length === 1) {
    session.pendingList = null; // Clear any old pending lists
    const record = memberToJsonRecord(findResult.results[0]);
    return {
      success: true,
      data: record,
      message: asJsonMessage({ member_details: [record] }),
      confidence: findResult.confidence,
    };
  }

  // Multiple results — save to session for follow-up
  session.pendingList = findResult.results;
  const records = findResult.results.map(memberToJsonRecord);
  return {
    success: true,
    multiple: true,
    count: findResult.results.length,
    data: records,
    message: asJsonMessage({
      multiple: true,
      count: records.length,
      member_details: records,
      prompt: "Please reply with the number to see full details.",
    }),
    confidence: findResult.confidence,
  };
}

module.exports = { handleFindMember };
