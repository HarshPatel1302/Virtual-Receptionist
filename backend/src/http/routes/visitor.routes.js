const { authenticateToken } = require("../middleware/auth");
const { isValidMobileNumber, pickMobileNumber } = require("../../domain/visitor/validators");

function buildVisitorRoutes(router, deps) {
  const { upload, sessionStore, visitorLogStore } = deps;

  router.use("/visitor", authenticateToken);

  router.post("/visitor/uploadFile", upload.single("file"), (req, res) => {
    if (!req.file) return res.status(400).json({ success: false, message: "No file" });
    res.json({ success: true, data: { file_path: `/uploads/${req.file.filename}` } });
  });

  router.post("/visitor/entry", async (req, res) => {
    try {
      const entry = req.body && typeof req.body === "object" ? req.body : {};
      const mobileNumber = pickMobileNumber(entry);

      if (!isValidMobileNumber(mobileNumber)) {
        return res.status(400).json({
          success: false,
          message: "Please provide a valid 10-digit mobile number starting with 6, 7, 8, or 9.",
        });
      }

      const visitorId = Number(`${Date.now()}${Math.floor(Math.random() * 1000)}`.slice(0, 13));
      return res.json({
        status_code: 200,
        success: true,
        data: { visitor_id: visitorId },
      });
    } catch (err) {
      console.error("Visitor entry error:", err);
      return res.status(500).json({ success: false, message: "Failed to save visitor entry" });
    }
  });

  router.post("/visitor/log", (req, res) => {
    try {
      const body = req.body && typeof req.body === "object" ? req.body : {};

      // Creation flow
      if (body.visitor_id != null || body.visitor_check_in != null || body.member_details != null) {
        const visitorId = body.visitor_id;
        const mobileNumber = pickMobileNumber(body);

        if (!visitorId) {
          return res.status(400).json({ success: false, message: "visitor_id is required" });
        }

        if (!isValidMobileNumber(mobileNumber)) {
          return res.status(400).json({
            success: false,
            message: "Please provide a valid 10-digit mobile number starting with 6, 7, 8, or 9.",
          });
        }

        const visitorLogId = Number(`${Date.now()}${Math.floor(Math.random() * 1000)}`.slice(0, 13));
        const inTime = String(body.visitor_check_in || body.in_time || "").trim() || new Date().toISOString();
        const purposeCategory = body.purpose_category ?? body.visitor_purpose_category_id ?? 1;
        const memberId = body.user_id ?? body.member_id ?? body.member_details?.[0]?.member_ids ?? null;

        const record = {
          visitor_log_id: visitorLogId,
          visitor_id: visitorId,
          mobile: mobileNumber,
          in_time: inTime,
          user_id: memberId,
          purpose_category: purposeCategory,
          company_id: body.company_id ?? null,
          company_name: body.company_name ?? null,
          member_details: body.member_details ?? null,
        };

        visitorLogStore.addEntry(record).catch((err) => {
          console.warn("Failed to persist visitor log:", err?.message || err);
        });

        return res.json({
          success: true,
          data: {
            visitor_log_id: visitorLogId,
            in_time: inTime,
            user_id: memberId,
            purpose_category: purposeCategory,
          },
        });
      }

      // Lookup flow
      const mobile = pickMobileNumber(body) || String(req.query.mobile || "").trim();
      if (!mobile) {
        return res.status(400).json({ success: false, message: "mobile is required" });
      }

      const found = visitorLogStore.findToday(mobile);
      return res.json({ success: true, data: found || null });
    } catch (err) {
      console.error("Visitor log lookup error:", err);
      return res.status(500).json({ success: false, message: "Failed to lookup visitor log" });
    }
  });

  router.post("/visitor/sendFcmNotification", (req, res) => {
    const name = String(req.body?.name || "").trim();
    if (name && /vip/i.test(name)) {
      return res.json({ success: true, message: "Visitor is always_allowed" });
    }
    return res.json({ success: true, message: "Member has been notified. Please wait for approval." });
  });

  router.get("/visitor/logs", async (req, res) => {
    if (!sessionStore.isConnected) {
      return res.status(503).json({ success: false, message: "Redis storage not available." });
    }

    try {
      const setKey = "logs:visitors:today";
      const logKeys = await sessionStore.client.sMembers(setKey);

      if (!logKeys || logKeys.length === 0) {
        return res.json({ success: true, count: 0, logs: [] });
      }

      const rawLogs = await sessionStore.client.mGet(logKeys);

      const parsedLogs = rawLogs
        .filter(val => val !== null)
        .map(val => JSON.parse(val))
        .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

      res.json({
        success: true,
        count: parsedLogs.length,
        logs: parsedLogs,
      });
    } catch (err) {
      console.error("[LogReader] Failed to fetch logs:", err);
      res.status(500).json({ success: false, message: "Failed to retrieve visitor logs." });
    }
  });

  return router;
}

module.exports = { buildVisitorRoutes };
