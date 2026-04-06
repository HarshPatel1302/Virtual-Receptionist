const { findMemberById } = require("../memberIndex");

async function handleRegisterVisitor(params, session) {
  const { visitor_name, visitor_mobile, coming_from, purpose, member_id } = params;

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

module.exports = { handleRegisterVisitor };
