const { findMemberById } = require("../memberIndex");

async function handleRegisterVisitor(params, session) {
  const { visitor_name, visitor_mobile, coming_from, purpose, member_id } = params;

  const numStr = String(visitor_mobile);

  // Stricter Regex: Starts with 6-9, exactly 10 digits
  const isValidMobile = /^[6-9]\d{9}$/.test(numStr);

  // Check for obvious dummy sequences
  const isDummy = /^(.)\1{9}$/.test(numStr) || numStr === "1234567890";

  if (!isValidMobile || isDummy) {
    return {
      success: false,
      message: "Please provide a valid 10-digit mobile number starting with 6, 7, 8, or 9.",
    };
  }

  const member = findMemberById(member_id);

  if (!member) {
    return {
      success: false,
      message: "Could not find the member specified.",
    };
  }

  // Store visitor info in session for the frontend flow
  session.visitor_name = visitor_name;
  session.visitor_mobile = visitor_mobile;
  session.coming_from = coming_from || (purpose === "Delivery" ? "Delivery" : "Guest");
  session.purpose = purpose;
  session.member_details = [member];

  return {
    success: true,
    trigger_flow: "register_visitor",
    visitor_info: {
      name: visitor_name,
      mobile: visitor_mobile,
      coming_from: session.coming_from,
      purpose: purpose
    },
    member_info: member,
    message: `Initiating ${purpose} registration for ${visitor_name} to visit ${member.name}.`,
  };
}

async function handleUpdateVisitorInfo(params, session) {
  // Simply return the params so the frontend can update its state
  return {
    success: true,
    data: params
  };
}

module.exports = { handleRegisterVisitor, handleUpdateVisitorInfo };
