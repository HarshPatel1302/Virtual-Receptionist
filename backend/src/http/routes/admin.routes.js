const fs = require("fs");
const { expandMembers, buildIndex } = require("../../domain/members/memberIndex");
const { syncMembersToRedis } = require("../../infrastructure/memberRegistry");
const { authenticateToken } = require("../middleware/auth");

function buildAdminRoutes(app, deps) {
  const { sessionStore, getSearchableCount, setSearchableCount, memberDataPath, redisMemberKey } = deps;

  app.get("/health", (req, res) => {
    res.json({ status: "ok", totalMembers: getSearchableCount() });
  });

  app.post("/reload-data", authenticateToken, async (req, res) => {
    try {
      console.log("[Admin] Manual data reload requested.");

      let data;
      if (req.body && req.body.member_details) {
        data = req.body;
        await syncMembersToRedis(sessionStore, data);
      } else if (fs.existsSync(memberDataPath)) {
        const content = await fs.promises.readFile(memberDataPath, "utf8");
        data = JSON.parse(content);
        await syncMembersToRedis(sessionStore, data);
      } else if (sessionStore?.isConnected) {
        const cached = await sessionStore.client.get(redisMemberKey);
        if (cached) data = JSON.parse(cached);
      }

      if (!data) {
        return res.status(404).json({ success: false, message: "No data source found to reload." });
      }

      const expanded = expandMembers(data);
      buildIndex(expanded);
      setSearchableCount(expanded.length);

      res.json({
        success: true,
        totalMembers: expanded.length,
        message: "Stationary data reloaded and Redis synced.",
      });
    } catch (err) {
      console.error("Reload failed:", err);
      res.status(500).json({ success: false, message: "Failed to reload member data." });
    }
  });

  app.post("/session/cleanup", authenticateToken, async (req, res) => {
    const { sessionId } = req.body;
    if (sessionId) {
      await sessionStore.destroy(sessionId);
      res.json({ success: true, message: `Session ${sessionId} cleaned up.` });
    } else {
      res.status(400).json({ success: false, message: "No sessionId provided." });
    }
  });
}

module.exports = { buildAdminRoutes };
