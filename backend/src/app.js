require("dotenv").config();

const express = require("express");
const fs = require("fs");
const path = require("path");

const { corsMiddleware } = require("./http/middleware/cors");
const { proxyRequest } = require("./http/proxy");
const { buildAuthRoutes } = require("./http/routes/auth.routes");
const { buildVisitorRoutes } = require("./http/routes/visitor.routes");
const { buildChatRoutes } = require("./http/routes/chat.routes");
const { buildAdminRoutes } = require("./http/routes/admin.routes");

const SessionStore = require("./infrastructure/sessionStore");
const VisitorLogStore = require("./infrastructure/visitorLogStore");
const { createUploadMiddleware } = require("./infrastructure/uploads");
const {
  REDIS_MEMBER_KEY,
  DEFAULT_MEMBER_DATA_PATH,
  reloadMemberData,
} = require("./infrastructure/memberRegistry");

/**
 * Build and wire the Express application. The behavior, URLs and response
 * shapes are preserved 1:1 with the original monolith.
 */
async function createApp(options = {}) {
  const app = express();

  app.use(corsMiddleware());

  // --- LOCAL PROXY ROUTES (must be defined BEFORE express.json) ---
  app.all("/auth-api/*", (req, res) => {
    proxyRequest(req, res, "societybackend.cubeone.in", "/api");
  });
  app.all("/visitor-api/*", (req, res) => {
    proxyRequest(req, res, "stggateapi.cubeone.in", "/api");
  });

  app.use(express.json({ limit: "1mb" }));

  // Static frontend (Vite build) + root /public for uploads
  const repoRoot = path.join(__dirname, "..", "..");
  const frontendDir = fs.existsSync(path.join(repoRoot, "frontend")) ? "frontend" : "avatar";
  const distPath = path.join(repoRoot, frontendDir, "dist");
  if (fs.existsSync(distPath)) {
    console.log(`[Server] Serving production frontend from ${distPath}`);
    app.use(express.static(distPath));
  } else {
    console.warn(`[Server] Production frontend not found at ${distPath}. Run 'npm run build' first.`);
  }
  app.use(express.static(path.join(repoRoot, "public")));

  // --- Stores ---
  const sessionStore = new SessionStore({
    redisUrl: process.env.REDIS_URL,
    ttl: 60 * 60,
  });
  await sessionStore.connect();

  const visitorLogsPath = options.visitorLogsPath
    || (process.env.NODE_ENV === "test" ? null : path.join(repoRoot, "visitor_logs.json"));
  const visitorLogStore = new VisitorLogStore({ filePath: visitorLogsPath });
  if (visitorLogsPath) await visitorLogStore.load();

  // --- Member registry seed/load ---
  const memberDataPath = options.memberDataPath || DEFAULT_MEMBER_DATA_PATH;
  let searchableCount = await reloadMemberData(sessionStore, {
    data: options.data,
    memberDataPath,
    forceReloadFromFile: options.forceReloadFromFile,
  });

  // --- Uploads ---
  const { upload } = createUploadMiddleware();

  // --- API router ---
  const apiRouter = express.Router();
  buildAuthRoutes(apiRouter);
  buildVisitorRoutes(apiRouter, { upload, sessionStore, visitorLogStore });

  // Modern UI upload path (mounted on the root app, not `/api`)
  app.post("/api/v1/upload-cover", upload.single("cover_image"), (req, res) => {
    if (!req.file) return res.status(400).json({ success: false, message: "No file provided" });
    console.log(`[Server] Image uploaded: ${req.file.filename}`);
    res.json({
      success: true,
      status: "success",
      data: { file_path: `/uploads/${req.file.filename}` },
    });
  });

  app.use("/api", apiRouter);

  // --- Assistant / AI Endpoints ---
  buildChatRoutes(app, { sessionStore });

  // --- Admin / Health ---
  buildAdminRoutes(app, {
    sessionStore,
    getSearchableCount: () => searchableCount,
    setSearchableCount: (n) => { searchableCount = n; },
    memberDataPath,
    redisMemberKey: REDIS_MEMBER_KEY,
  });

  return { app, searchableCount, sessionStore, visitorLogStore };
}

module.exports = { createApp };
