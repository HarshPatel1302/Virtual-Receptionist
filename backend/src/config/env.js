/**
 * Centralized environment access. Read once on import; throw early on
 * production-only constraints.
 */
const JWT_SECRET = process.env.JWT_SECRET || "dev-secret-keep-it-safe";

if (JWT_SECRET === "dev-secret-keep-it-safe" && process.env.NODE_ENV === "production") {
  throw new Error("JWT_SECRET environment variable is required in production");
}

const ACCEPT_OPAQUE_TOKENS = process.env.ACCEPT_OPAQUE_TOKENS !== "false";

const ALLOWED_ORIGINS = (
  process.env.ALLOWED_ORIGINS
  || "http://localhost:3000,http://127.0.0.1:3000,https://virtualrp.cubeone.in"
).split(",");

module.exports = {
  JWT_SECRET,
  ACCEPT_OPAQUE_TOKENS,
  ALLOWED_ORIGINS,
};
