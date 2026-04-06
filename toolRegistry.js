const TOOLS = [
  {
    name: "find_member",
    description: `Search for a society member by name. 
      Use this when user asks for member details, 
      contact info, email, mobile, or unit number 
      of any person or company.`,
    parameters: {
      type: "object",
      properties: {
        name: {
          type: "string",
          description: `The full or partial name of 
            the member to search for`,
        },
      },
      required: ["name"],
    },
  },

  {
    name: "register_visitor",
    description: `Initiate the visitor registration process. 
      Use this ONLY after you have:
      1. Found the correct member using find_member
      2. Collected the visitor's full name
      3. Collected the visitor's mobile number
      4. Collected where they are coming from (optional)
      
      When this tool is called, the system will capture a photo 
      and complete the registration automatically.`,
    parameters: {
      type: "object",
      properties: {
        visitor_name: {
          type: "string",
          description: "Full name of the visitor",
        },
        visitor_mobile: {
          type: "string",
          description: "A valid 10-digit Indian mobile number starting with 6, 7, 8, or 9 (e.g., 9876543210).",
        },
        coming_from: {
          type: "string",
          description: "Where the visitor is coming from (e.g. Amazon, Guest)",
        },
        purpose: {
          type: "string",
          enum: ["Meeting", "Delivery"],
          description: "The purpose of the visit",
        },
        member_id: {
          type: "number",
          description: "The member_ids of the person being visited",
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
