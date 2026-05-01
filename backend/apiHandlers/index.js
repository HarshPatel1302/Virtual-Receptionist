const { handleFindMember } = require("./memberHandler");
const { handleRegisterVisitor, handleUpdateVisitorInfo } = require("./visitorHandler");

// Map tool names to handler functions
const handlers = {
  find_member: handleFindMember,
  register_visitor: handleRegisterVisitor,
  update_visitor_info: handleUpdateVisitorInfo,
};

module.exports = { handlers };
