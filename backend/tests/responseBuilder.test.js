const { formatSingleMember, buildResponse, handleNumberReply } = require("../src/domain/chat/responseBuilder");

describe("responseBuilder", () => {
  test("formatSingleMember shows name and unit but hides sensitive info", () => {
    const s = formatSingleMember({
      name: "Kavita Kawale",
      building_unit: "A-101",
      email: "kavita@midasit.com",
      mobile_number: "9930265826",
      member_ids: 390,
    });
    expect(s).toContain("👤 Name: Kavita Kawale");
    expect(s).toContain("🏢 Unit: A-101");
    expect(s).not.toContain("kavita@midasit.com");
    expect(s).not.toContain("9930265826");
  });

  test("buildResponse returns numbered list for multiple exact results", () => {
    const session = {};
    const res = buildResponse(
      {
        confidence: "exact",
        results: [
          { name: "A", unit_id: 1, member_ids: 11 },
          { name: "B", unit_id: 2, member_ids: 22 },
        ],
      },
      "A",
      session
    );
    expect(res).toContain("Found 2 members matching");
    expect(session.pendingList).toHaveLength(2);
  });

  test("handleNumberReply returns member or asks to search first", () => {
    const session = {};
    expect(handleNumberReply("1", session)).toBe("Please search for a member name first.");
    session.pendingList = [
      {
        name: "Kavita Kawale",
        building_unit: "A-101",
        email: "kavita@midasit.com",
        mobile_number: "9930265826",
        member_ids: 390,
      },
    ];
    const reply = handleNumberReply("1", session);
    expect(reply).toContain("👤 Name: Kavita Kawale");
    expect(session.pendingList).toBeNull();
  });
});
