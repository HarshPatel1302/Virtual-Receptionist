const jwt = require("jsonwebtoken");
const { JWT_SECRET, ACCEPT_OPAQUE_TOKENS } = require("../../config/env");

/**
 * Verifies a Bearer JWT, with an opt-out fallback for opaque CubeOne tokens
 * that we cannot validate locally. This preserves the original behavior.
 */
function authenticateToken(req, res, next) {
  const headers = req.headers || {};
  const authHeader = headers["authorization"] || headers["Authorization"];
  const token = authHeader && authHeader.split(" ")[1];
  if (!token) return res.status(401).json({ success: false, message: "Access denied. No token provided." });

  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (!err) {
      req.user = user;
      next();
      return;
    }

    if (!ACCEPT_OPAQUE_TOKENS) {
      return res.status(403).json({ success: false, message: "Invalid or expired token." });
    }

    req.user = { token, external: true };
    next();
  });
}

module.exports = { authenticateToken };
