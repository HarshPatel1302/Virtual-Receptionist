const fs = require("fs");
const path = require("path");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");
const { JWT_SECRET } = require("../../config/env");

function buildAuthRoutes(router) {
  router.post("/login", async (req, res) => {
    const { username, password } = req.body;
    try {
      const mockEnabled = process.env.MOCK_LOGIN === "true" || process.env.NODE_ENV === "test";
      if (mockEnabled) {
        const token = jwt.sign({ username: String(username || "mock") }, JWT_SECRET, { expiresIn: "24h" });
        return res.json({
          success: true,
          token,
          message: "Logged in successfully",
          mock: true,
        });
      }

      // Preserved historical path: backend/src/users.json
      const usersPath = path.join(__dirname, "..", "..", "users.json");
      const usersData = await fs.promises.readFile(usersPath, "utf8");
      const users = JSON.parse(usersData);
      const user = users.find(u => u.username === username);

      if (user && await bcrypt.compare(password, user.passwordHash)) {
        const token = jwt.sign({ username: user.username }, JWT_SECRET, { expiresIn: "24h" });
        return res.json({
          success: true,
          token,
          message: "Logged in successfully"
        });
      }
      res.status(401).json({ success: false, message: "Invalid username or password" });
    } catch (err) {
      console.error("Login error:", err);
      res.status(500).json({ success: false, message: "Server error during login" });
    }
  });

  return router;
}

module.exports = { buildAuthRoutes };
