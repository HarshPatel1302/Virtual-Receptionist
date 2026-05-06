const cors = require("cors");
const { ALLOWED_ORIGINS } = require("../../config/env");

function corsMiddleware() {
  return cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      if (ALLOWED_ORIGINS.indexOf(origin) !== -1 || process.env.NODE_ENV !== "production") {
        callback(null, true);
      } else {
        callback(new Error("Not allowed by CORS"));
      }
    },
    credentials: true,
  });
}

module.exports = { corsMiddleware };
