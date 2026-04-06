const request = require("supertest");
const { createApp } = require("../serverApp");
const { findMemberById } = require("../memberIndex");
const path = require("path");
const fs = require("fs");

describe("Visitor Management Behavior Tests", () => {
  let app;
  let sessionStore;
  const sessionsPath = path.join(__dirname, "test_sessions_visitor.json");

  const mockData = {
    member_details: [
      {
        name: "Test Member",
        unit_id: 1,
        member_ids: 123,
        email: "test@example.com",
        mobile_number: "9876543210",
        building_unit: "A-101"
      }
    ]
  };

  beforeAll(async () => {
    const result = await createApp({ data: mockData, sessionsPath });
    app = result.app;
    sessionStore = result.sessionStore;
  });

  afterAll(async () => {
    if (sessionStore) sessionStore.close();
    if (fs.existsSync(sessionsPath)) fs.unlinkSync(sessionsPath);
  });

  describe("Member Indexing", () => {
    test("findMemberById should return correct member", () => {
      const member = findMemberById(123);
      expect(member).toBeDefined();
      expect(member.name).toBe("Test Member");
    });

    test("findMemberById should return null for non-existent ID", () => {
      const member = findMemberById(999);
      expect(member).toBeNull();
    });
  });

  describe("Visitor API Endpoints", () => {
    test("POST /visitor/uploadFile should upload a file and return path", async () => {
      const testFilePath = path.join(__dirname, "test_image.jpg");
      fs.writeFileSync(testFilePath, "mock image content");

      const response = await request(app)
        .post("/visitor/uploadFile")
        .attach("file", testFilePath);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.file_path).toMatch(/^\/uploads\/visitor_\d+\.jpg$/);

      // Cleanup
      fs.unlinkSync(testFilePath);
    });

    test("POST /visitor/entry should return a visitor_id", async () => {
      const response = await request(app)
        .post("/visitor/entry")
        .send({
          name: "John Doe",
          mobile_number: "9876543210",
          visitor_image: "/uploads/test.jpg",
          coming_from: "Amazon",
          company_id: 8196,
          in_gate: "false"
        });

      expect(response.status).toBe(200);
      expect(response.body.status_code).toBe(200);
      expect(response.body.data.visitor_id).toBeDefined();
    });

    test("POST /visitor/entry should FAIL if mobile_number is not 10 digits", async () => {
      const response = await request(app)
        .post("/visitor/entry")
        .send({
          name: "John Doe",
          mobile_number: "123", // Invalid length
          visitor_image: "/uploads/test.jpg",
          coming_from: "Amazon",
          company_id: 8196
        });

      expect(response.status).toBe(400);
      expect(response.body.message).toBe("Please provide a valid 10-digit mobile number starting with 6, 7, 8, or 9.");
    });

    test("POST /visitor/log should return a visitor_log_id", async () => {
      const response = await request(app)
        .post("/visitor/log")
        .send({
          visitor_id: 555,
          visitor_purpose_category_id: 1,
          visitor_count: 1,
          visitor_coming_from: "Guest",
          visitor_check_in: "2026-04-03 12:00:00",
          is_always_allowed: false,
          company_id: 8196,
          company_name: "cyberone",
          in_gate: "cyberone lobby",
          member_details: [mockData.member_details[0]]
        });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.visitor_log_id).toBeDefined();
    });

    test("POST /visitor/sendFcmNotification should return notification message", async () => {
      const response = await request(app)
        .post("/visitor/sendFcmNotification")
        .send({
          name: "John Doe",
          file: "/uploads/test.jpg",
          mobile: "1234567890",
          member_mobile_number: "9876543210",
          purpose: "1",
          in_time: "2026-04-03 12:00:00",
          user_id: 123,
          coming_from: "Amazon",
          visitor_count: 1,
          company_id: 8196,
          visitor_id: 555,
          member_id: 123,
          purpose_category: "1",
          visitor_log_id: 888,
          self_check_in: "false"
        });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.message).toBe("Member has been notified. Please wait for approval.");
    });

    test("POST /visitor/sendFcmNotification should return auto-approval for 'VIP' in name", async () => {
      const response = await request(app)
        .post("/visitor/sendFcmNotification")
        .send({ name: "VIP Guest" });

      expect(response.body.message).toBe("Visitor is always_allowed");
    });
  });

  describe("Tool Execution", () => {
    test("POST /tool-execute should call register_visitor successfully", async () => {
      const response = await request(app)
        .post("/tool-execute")
        .send({
          toolName: "register_visitor",
          params: {
            visitor_name: "John Smith",
            visitor_mobile: "9998887776",
            coming_from: "Courier",
            member_id: 123
          },
          sessionId: "test-session"
        });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.trigger_flow).toBe("register_visitor");
      expect(response.body.visitor_info.name).toBe("John Smith");
      expect(response.body.member_info.name).toBe("Test Member");
    });
  });
});
