const { expandMembers, buildIndex, findMember, normalizeName } = require("../src/domain/members/memberIndex");

describe("memberIndex", () => {
  test("normalizeName lowercases and strips prefixes", () => {
    expect(normalizeName("Mr. Kavita Kawale")).toBe("kavita kawale");
    expect(normalizeName("mrs kavita kawale")).toBe("s kavita kawale");
    expect(normalizeName(" M/s. ACME Pvt. Ltd. ")).toBe("acme pvt ltd");
  });

  test("expandMembers splits comma-separated names", () => {
    const data = {
      member_details: [
        { name: "Pathik Thumar, Mr. Prathik Thumar, Mr. Chathur Thumar", unit_id: 1 },
      ],
    };
    const expanded = expandMembers(data);
    expect(expanded).toHaveLength(3);
    expect(expanded.map((r) => r.searchName)).toEqual([
      "Pathik Thumar",
      "Mr. Prathik Thumar",
      "Mr. Chathur Thumar",
    ]);
  });

  test("findMember exact match returns confidence exact", () => {
    const expanded = [
      { name: "Kavita Kawale", searchName: "Kavita Kawale", unit_id: 73, member_ids: 390 },
    ];
    buildIndex(expanded);
    const result = findMember("Kavita Kawale");
    expect(result.confidence).toBe("exact");
    expect(result.results).toHaveLength(1);
    expect(result.results[0].name).toBe("Kavita Kawale");
  });

  test("findMember last name match returns records via exact key", () => {
    const expanded = [
      { name: "Kavita Kawale", searchName: "Kavita Kawale", unit_id: 73, member_ids: 390 },
      { name: "Sandeep Kawale", searchName: "Sandeep Kawale", unit_id: 74, member_ids: 391 },
    ];
    buildIndex(expanded);
    const result = findMember("Kawale");
    expect(result.confidence).toBe("exact");
    expect(result.results).toHaveLength(2);
  });
});
