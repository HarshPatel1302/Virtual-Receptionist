const { createApp } = require("../src");
const { findMemberById } = require("../src/domain/members/memberIndex");
const path = require("path");
const fs = require("fs");

function findRouteHandler(app, method, fullPath) {
  const normalized = fullPath.startsWith("/") ? fullPath : `/${fullPath}`;
  const stack = app?._router?.stack || [];

  const findInStack = (layers, targetPath) => {
    for (const layer of layers) {
      if (layer?.route) {
        if (layer.route.path !== targetPath) continue;
        if (!layer.route.methods?.[method]) continue;
        const routeStack = layer.route.stack || [];
        const routeLayer = routeStack[routeStack.length - 1];
        if (routeLayer?.handle) return routeLayer.handle;
      } else if (layer?.name === "router" && layer?.handle?.stack && layer?.regexp) {
        const m = layer.regexp.exec(targetPath);
        if (!m) continue;
        const consumed = m[0] || "";
        const remaining = targetPath.slice(consumed.length) || "/";
        const handler = findInStack(layer.handle.stack, remaining);
        if (handler) return handler;
      }
    }
    return null;
  };

  const handler = findInStack(stack, normalized);
  if (!handler) throw new Error(`Route not found: ${method.toUpperCase()} ${normalized}`);
  return handler;
}

function callHandler(handler, { body = {}, query = {}, params = {}, headers = {}, file = null } = {}) {
  return new Promise((resolve, reject) => {
    const req = { body, query, params, headers };
    if (file) req.file = file;

    const res = {
      statusCode: 200,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(payload) {
        resolve({ status: this.statusCode, body: payload });
      },
    };

    try {
      const maybe = handler(req, res, (err) => (err ? reject(err) : resolve({ status: 200 })));
      if (maybe && typeof maybe.then === "function") maybe.catch(reject);
    } catch (e) {
      reject(e);
    }
  });
}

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
    if (sessionStore) await sessionStore.close();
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
      const handler = findRouteHandler(app, "post", "/api/visitor/uploadFile");
      const response = await callHandler(handler, {
        file: { filename: `visitor_${Date.now()}.jpg` },
      });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.file_path).toMatch(/^\/uploads\/visitor_\d+\.jpg$/);
    });

    test("POST /visitor/entry should return a visitor_id", async () => {
      const handler = findRouteHandler(app, "post", "/api/visitor/entry");
      const response = await callHandler(handler, {
        body: {
          name: "John Doe",
          mobile_number: "9876543210",
          visitor_image: "/uploads/test.jpg",
          coming_from: "Amazon",
          company_id: 8196,
          in_gate: "false",
        },
      });

      expect(response.status).toBe(200);
      expect(response.body.status_code).toBe(200);
      expect(response.body.data.visitor_id).toBeDefined();
    });

    test("POST /visitor/entry should FAIL if mobile_number is not 10 digits", async () => {
      const handler = findRouteHandler(app, "post", "/api/visitor/entry");
      const response = await callHandler(handler, {
        body: {
          name: "John Doe",
          mobile_number: "123", // Invalid length
          visitor_image: "/uploads/test.jpg",
          coming_from: "Amazon",
          company_id: 8196,
        },
      });

      expect(response.status).toBe(400);
      expect(response.body.message).toBe("Please provide a valid 10-digit mobile number starting with 6, 7, 8, or 9.");
    });

    test("POST /visitor/log should return a visitor_log_id", async () => {
      const handler = findRouteHandler(app, "post", "/api/visitor/log");
      const response = await callHandler(handler, {
        body: {
          visitor_id: 555,
          mobile_number: "9876543210",
          visitor_purpose_category_id: 1,
          visitor_count: 1,
          visitor_coming_from: "Guest",
          visitor_check_in: "2026-04-03 12:00:00",
          is_always_allowed: false,
          company_id: 8196,
          company_name: "cyberone",
          in_gate: "cyberone lobby",
          member_details: [mockData.member_details[0]],
        },
      });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.visitor_log_id).toBeDefined();
    });

    test("POST /visitor/sendFcmNotification should return notification message", async () => {
      const handler = findRouteHandler(app, "post", "/api/visitor/sendFcmNotification");
      const response = await callHandler(handler, {
        body: {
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
          self_check_in: "false",
        },
      });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.message).toBe("Member has been notified. Please wait for approval.");
    });

    test("POST /visitor/sendFcmNotification should return auto-approval for 'VIP' in name", async () => {
      const handler = findRouteHandler(app, "post", "/api/visitor/sendFcmNotification");
      const response = await callHandler(handler, { body: { name: "VIP Guest" } });

      expect(response.body.message).toBe("Visitor is always_allowed");
    });
  });

  describe("Tool Execution", () => {
    test("POST /tool-execute should call register_visitor successfully", async () => {
      const handler = findRouteHandler(app, "post", "/tool-execute");
      const response = await callHandler(handler, {
        body: {
          toolName: "register_visitor",
          params: {
            visitor_name: "John Smith",
            visitor_mobile: "9998887776",
            coming_from: "Courier",
            member_id: 123
          },
          sessionId: "test-session"
        },
      });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.trigger_flow).toBe("register_visitor");
      expect(response.body.visitor_info.name).toBe("John Smith");
      expect(response.body.member_info.name).toBe("Test Member");
    });
  });
});
