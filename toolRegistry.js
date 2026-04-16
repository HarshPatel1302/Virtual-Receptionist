const TOOLS = [
  {
    name: "find_member",
    description: "Search for a society member by name. Use to verify resident existence.",
    parameters: {
      type: "object",
      properties: {
        name: {
          type: "string",
          description: "Full or partial name of the member.",
        },
      },
      required: ["name"],
    },
  },

  {
    name: "register_visitor",
    description: "Submit final visitor registration. REQUIRED: Valid find_member result, visitor name, 10-digit mobile, and purpose.",
    parameters: {
      type: "object",
      properties: {
        visitor_name: {
          type: "string",
          description: "Full name of the visitor",
        },
        visitor_mobile: {
          type: "string",
          description: "10-digit Indian mobile number (e.g. 9876543210).",
        },
        coming_from: {
          type: "string",
          description: "Coming from (e.g. Amazon, Guest)",
        },
        purpose: {
          type: "string",
          enum: ["Meeting", "Delivery"],
          description: "Purpose of visit",
        },
        member_id: {
          type: "number",
          description: "The member_ids from find_member result",
        },
      },
      required: ["visitor_name", "visitor_mobile", "member_id", "purpose"],
    },
  },

  // FUTURE APIS — add here following same pattern:
  // {
  //   name: "get_maintenance_dues",
  //   description: "...",
  //   parameters: { ... }
  // },
  // {
  //   name: "get_visitor_log",
  //   description: "...",
  //   parameters: { ... }
  // },
  // {
  //   name: "book_amenity",
  //   description: "...",
  //   parameters: { ... }
  // }
];

module.exports = { TOOLS };
