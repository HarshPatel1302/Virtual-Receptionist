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

  {
    name: "update_visitor_info",
    description: "Update the visitor's information (name, mobile, or purpose) as it is being gathered during the conversation. Use this as soon as you learn any detail to update the UI.",
    parameters: {
      type: "object",
      properties: {
        visitor_name: {
          type: "string",
          description: "Full name of the visitor",
        },
        visitor_mobile: {
          type: "string",
          description: "10-digit mobile number",
        },
        purpose: {
          type: "string",
          description: "Purpose of visit",
        },
        resident_name: {
          type: "string",
          description: "Name of the resident being visited",
        }
      },
    },
  },
];

module.exports = { TOOLS };
