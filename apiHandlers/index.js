const { handleFindMember } = require("./memberHandler");
const { handleRegisterVisitor } = require("./visitorHandler");

// Map tool names to handler functions
const handlers = {
  find_member: handleFindMember,
  register_visitor: handleRegisterVisitor,

  // FUTURE — add new handlers here:
  // get_maintenance_dues: handleMaintenanceDues,
  // get_visitor_log: handleVisitorLog,
  // book_amenity: handleBookAmenity,
};

module.exports = { handlers };

