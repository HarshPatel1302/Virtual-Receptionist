const { createApp } = require("../serverApp");

function getFirstRouteHandler(app, method, path) {
  const stack = app?._router?.stack || [];
  for (const layer of stack) {
    if (!layer?.route) continue;
    if (layer.route.path !== path) continue;
    if (!layer.route.methods?.[method]) continue;
    const routeStack = layer.route.stack || [];
    const routeLayer = routeStack[routeStack.length - 1];
    if (routeLayer?.handle) return routeLayer.handle;
  }
  throw new Error(`Route not found: ${method.toUpperCase()} ${path}`);
}

function callHandler(handler, { body = {}, query = {}, params = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = { body, query, params, headers: {} };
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

describe("behavior: chat + tools", () => {
  const fixture = {
    member_details: [
      {
        name: "Kavita Kawale",
        unit_id: 73,
        member_ids: 390,
        email: "kavita@midasit.com",
        mobile_number: "9930265826",
        building_unit: "Kavita Kawale",
        member_old_sso_id: 100252,
      },
      {
        name: "Sandeep Kumar",
        unit_id: 10,
        member_ids: 111,
        email: null,
        mobile_number: "9000000000",
        building_unit: "B-201",
        member_old_sso_id: 200,
      },
    ],
  };

  test("Given empty message, when /chat is called, then greeting is returned", async () => {
    const { app, sessionStore } = await createApp({ data: fixture });
    const handler = getFirstRouteHandler(app, "post", "/chat");
    const res = await callHandler(handler, { body: { message: "", sessionId: "s1" } });
    expect(res.status).toBe(200);
    expect(res.body.reply).toContain("Hello! 👋");
    await sessionStore.close();
  });

  test("Given short message, when /chat is called, then min length message is returned", async () => {
    const { app, sessionStore } = await createApp({ data: fixture });
    const handler = getFirstRouteHandler(app, "post", "/chat");
    const res = await callHandler(handler, { body: { message: "ka", sessionId: "s1" } });
    expect(res.body.reply).toBe("Please enter at least 3 characters.");
    await sessionStore.close();
  });

  test("Given tools endpoint, when /tools is called, then tools list is returned", async () => {
    const { app, sessionStore } = await createApp({ data: fixture });
    const handler = getFirstRouteHandler(app, "get", "/tools");
    const res = await callHandler(handler);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.tools)).toBe(true);
    expect(res.body.tools[0]).toHaveProperty("name", "find_member");
    await sessionStore.close();
  });

  test("Given find_member tool, when /tool-execute runs, then success true returned", async () => {
    const { app, sessionStore } = await createApp({ data: fixture });
    const handler = getFirstRouteHandler(app, "post", "/tool-execute");
    const res = await callHandler(handler, {
      body: { toolName: "find_member", params: { name: "Kavita" }, sessionId: "s1" },
    });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.message).toContain("Kavita");
    await sessionStore.close();
  });
});
