require("dotenv").config();

const express = require("express");
const fs = require("fs");
const path = require("path");
const WebSocket = require("ws");
const multer = require("multer");
const OpusScript = require("opusscript");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");

const JWT_SECRET = process.env.JWT_SECRET || "dev-secret-keep-it-safe";
if (JWT_SECRET === "dev-secret-keep-it-safe" && process.env.NODE_ENV === "production") {
  throw new Error("JWT_SECRET environment variable is required in production");
}



const { expandMembers, buildIndex, findMember } = require("./memberIndex");
const { buildResponse, handleNumberReply, getLLMResponse } = require("./responseBuilder");
const { TOOLS } = require("./toolRegistry");
const { executeTool } = require("./toolExecutor");
const SessionStore = require("./sessionStore");
const VisitorLogStore = require("./visitorLogStore");

function isValidMobileNumber(value) {
  const numStr = String(value ?? "").trim();
  const isValidMobile = /^[6-9]\d{9}$/.test(numStr);
  const isDummy = /^(.)\1{9}$/.test(numStr) || numStr === "1234567890";
  return isValidMobile && !isDummy;
}

function pickMobileNumber(payload) {
  if (!payload || typeof payload !== "object") return "";
  return String(
    payload.mobile_number ??
    payload.mobile ??
    payload.mobileNumber ??
    payload.phone ??
    payload.phone_number ??
    ""
  ).trim();
}

// Middleware to verify JWT
const authenticateToken = (req, res, next) => {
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

    // Production Auth API returns an opaque/RS256 token we cannot verify locally.
    // Allow it as a bearer credential so the frontend can call the assistant endpoints
    // using the same token it uses for Visitor APIs.
    const acceptOpaque = process.env.ACCEPT_OPAQUE_TOKENS !== "false";
    if (!acceptOpaque) return res.status(403).json({ success: false, message: "Invalid or expired token." });

    req.user = { token, external: true };
    next();
  });
};

async function createApp(options = {}) {
  const app = express();
  app.use(express.json({ limit: "1mb" }));
  app.use(express.static(path.join(__dirname, "public")));

  const sessionStore = new SessionStore({
    redisUrl: process.env.REDIS_URL,
    ttl: 60 * 60
  });
  await sessionStore.connect();

  const visitorLogsPath = options.visitorLogsPath || (process.env.NODE_ENV === "test" ? null : path.join(__dirname, "visitor_logs.json"));
  const visitorLogStore = new VisitorLogStore({ filePath: visitorLogsPath });
  if (visitorLogsPath) await visitorLogStore.load();
  const greetings = new Set(["hi", "hello", "hey", "help", "start"]);

  async function handleEntry(req, res) {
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
        data: {
          visitor_id: visitorId,
        },
      });
    } catch (err) {
      console.error("Visitor entry error:", err);
      return res.status(500).json({ success: false, message: "Failed to save visitor entry" });
    }
  }

  function handleLog(req, res) {
    try {
      const body = req.body && typeof req.body === "object" ? req.body : {};

      // Creation flow (used by the frontend registration pipeline)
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

      // Lookup flow (backwards compatible)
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
  }

  function handleFcm(req, res) {
    const name = String(req.body?.name || "").trim();
    if (name && /vip/i.test(name)) {
      return res.json({ success: true, message: "Visitor is always_allowed" });
    }
    return res.json({ success: true, message: "Member has been notified. Please wait for approval." });
  }

  const memberDataPath = options.memberDataPath || path.join(__dirname, "member_details.json");
  let searchableCount = 0;

  async function reloadMemberData() {
    let data;
    if (options.data && !options.forceReloadFromFile) {
      data = options.data;
    } else {
      try {
        const content = await fs.promises.readFile(memberDataPath, "utf8");
        data = JSON.parse(content);
      } catch (err) {
        console.error("Failed to load member data:", err);
        data = [];
      }
    }
    const expanded = expandMembers(data);
    buildIndex(expanded);
    searchableCount = expanded.length;
    return searchableCount;
  }

  await reloadMemberData();

  const pendingRegistrations = new Map(); // Track active flows to prevent duplicates

  // Setup multer for visitor photo uploads
  const uploadDir = path.join(__dirname, "public", "uploads");
  if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
  }

  const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, uploadDir),
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname) || ".jpg";
      cb(null, `visitor_${Date.now()}${ext}`);
    },
  });
  const upload = multer({ storage });

  // --- Real Auth & API Prefix ---
  const apiRouter = express.Router();

  apiRouter.post("/login", async (req, res) => {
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

      const usersData = await fs.promises.readFile(path.join(__dirname, "users.json"), "utf8");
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

  // Protect all visitor routes below
  apiRouter.use("/visitor", authenticateToken);

  apiRouter.post("/visitor/uploadFile", upload.single("file"), (req, res) => {
    if (!req.file) return res.status(400).json({ success: false, message: "No file" });
    res.json({ success: true, data: { file_path: `/uploads/${req.file.filename}` } });
  });
  apiRouter.post("/visitor/entry", handleEntry);
  apiRouter.post("/visitor/log", handleLog);
  apiRouter.post("/visitor/sendFcmNotification", handleFcm);

  app.use("/api", apiRouter);

  // --- Assistant / AI Endpoints ---
  app.post("/chat", async (req, res) => {
    const message = typeof req.body?.message === "string" ? req.body.message : "";
    const sessionId = typeof req.body?.sessionId === "string" ? req.body.sessionId : "default";

    const session = await sessionStore.get(sessionId);

    const trimmed = message.trim();

    if (/^[1-9]$/.test(trimmed)) {
      const reply = handleNumberReply(trimmed, session);
      await sessionStore.markModified(sessionId);
      return res.json({ reply });
    }

    if (!trimmed) {
      return res.json({
        reply: `Hello! 👋 I am Priya, your CyberOne Assistant. I can help 
    you with visitor registration.`,
      });
    }

    const lower = trimmed.toLowerCase();
    if (greetings.has(lower)) {
      return res.json({
        reply: `Hello! 👋 I am Priya, your CyberOne Assistant. I can help 
    you with visitor registration.`,
      });
    }

    if (trimmed.length < 3) {
      return res.json({ reply: "Please enter at least 3 characters." });
    }

    const findResult = findMember(trimmed);

    // Check if it's a single member result to apply LLM
    const results = findResult?.results;
    if (results && results.length === 1 && process.env.GEMINI_API_KEY) {
      const llmReply = await getLLMResponse(results[0], trimmed);
      if (llmReply) {
        return res.json({ reply: llmReply });
      }
    }

    const responseText = buildResponse(findResult, trimmed, session);
    await sessionStore.markModified(sessionId);
    return res.json({ reply: responseText });
  });

  app.get("/tools", (req, res) => {
    res.json({ tools: TOOLS });
  });

  app.post("/tool-execute", authenticateToken, async (req, res) => {
    const toolName = typeof req.body?.toolName === "string" ? req.body.toolName : "";
    const params = req.body?.params && typeof req.body.params === "object" ? req.body.params : {};
    const sessionId = typeof req.body?.sessionId === "string" ? req.body.sessionId : "default";

    const session = await sessionStore.get(sessionId);

    const result = await executeTool(toolName, params, session);
    await sessionStore.markModified(sessionId);
    res.json(result);
  });

  app.get("/health", (req, res) => {
    res.json({ status: "ok", totalMembers: searchableCount });
  });

  app.post("/reload-data", authenticateToken, async (req, res) => {
    try {
      const count = await reloadMemberData();
      res.json({ success: true, totalMembers: count, message: "Member data reloaded successfully." });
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

  return { app, searchableCount, sessionStore, visitorLogStore };
}

function createVoiceWss(options = {}) {
  const port = Number(process.env.WS_PORT) || 3001;
  const host = process.env.WS_HOST || process.env.HOST || "127.0.0.1";
  const wss = new WebSocket.Server({
    port,
    host
  });

  const sessionStore = options.sessionStore;
  const filterUrl = process.env.FILTER_WS_URL || "ws://localhost:5001";

  wss.on("connection", (ws, req) => {
    // Authenticate WebSocket connection
    const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
    const token = url.searchParams.get("token");

    if (!token) {
      console.warn("WS Connection attempt without token");
      ws.close(1008, "Authentication required");
      return;
    }

    try {
      jwt.verify(token, JWT_SECRET);
      console.log("WS Authenticated successfully");
    } catch (err) {
      const acceptOpaque = process.env.ACCEPT_OPAQUE_TOKENS !== "false";
      if (!acceptOpaque) {
        console.warn("WS Authentication failed:", err.message);
        ws.close(1008, "Invalid token");
        return;
      }
      console.log("WS Authenticated (opaque token mode)");
    }

    let currentSessionId = "default-voice";
    let isPrimaryActive = true;
    let filterWs = null;
    let decoder = null;

    // --- CONNECT TO PYTHON DIARIZATION FILTER (Per-Session) ---
    function connectToFilter() {
      filterWs = new WebSocket(filterUrl);
      filterWs.on("open", () => {
        console.log(`[Session: ${currentSessionId}] Connected to Python Filter`);
      });
      filterWs.on("message", (msg) => {
        try {
          // Forward DIARIZATION STATUS to Browser (Small JSON)
          // Browser uses this to decide if it should send audio to Gemini
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(msg);
          }

          const data = JSON.parse(msg);
          if (data.type === "speaker_status") {
            isPrimaryActive = data.is_primary;
          }
        } catch (e) { }
      });
      filterWs.on("error", (err) => console.warn("Filter error:", err.message));
      filterWs.on("close", () => {
        console.log(`[Session: ${currentSessionId}] Filter disconnected`);
      });
    }
    connectToFilter();

    try {
      decoder = new OpusScript(16000, 1, OpusScript.Application.VOIP);
    } catch (err) {
      console.warn("Could not init OpusScript on server:", err.message);
    }

    ws.on("message", async (data) => {
      const message = JSON.parse(data);
      let session = {};

      if (message.sessionId && sessionStore) {
        currentSessionId = message.sessionId;
        session = await sessionStore.get(currentSessionId);
      }

      // --- HANDLE AUDIO RELAY TO FILTER (Analysis Only) ---
      if (message.type === "audio") {
        let pcmBuffer = null;

        if (message.mimeType === "audio/opus" && decoder) {
          try {
            const opusBuffer = Buffer.from(message.audio, "base64");
            pcmBuffer = decoder.decode(opusBuffer);
          } catch (err) {
            console.error("Opus Server Decoding Error:", err);
          }
        } else {
          pcmBuffer = Buffer.from(message.audio, "base64");
        }

        if (!pcmBuffer) return;

        // Forward to Python for ANALYSIS (BINARY TRANSFER)
        if (filterWs?.readyState === WebSocket.OPEN) {
          filterWs.send(pcmBuffer); // Raw binary buffer
        }

        // REDUNDANT RELAY REMOVED: 
        // We no longer send the audio back to the browser (type: "filtered_audio").
        // The browser now sends directly to Gemini to eliminate the double-hop delay.
      }

      // Handle filter reset command
      if (message.type === "reset_filter" && filterWs?.readyState === WebSocket.OPEN) {
        filterWs.send(JSON.stringify({ type: "reset_filter" }));
      }

      // Log transcripts from Gemini for visibility
      if (message.type === "transcript") {
        const icon = message.role === "user" ? "🗣️" : "🤖";
        console.log(`${icon} [${message.role.toUpperCase()}]: ${message.text}`);
      }

      // Handle tool_call from frontend
      if (message.type === "tool_call") {
        const result = await executeTool(message.toolName, message.params, session);
        if (sessionStore) await sessionStore.markModified(currentSessionId);
        ws.send(
          JSON.stringify({
            type: "tool_result",
            toolName: message.toolName,
            callId: message.callId,
            result: result,
          })
        );
      }

      // Handle number selection (follow-up)
      if (message.type === "selection") {
        const idx = Number(message.number) - 1;
        const list = Array.isArray(session.pendingList) ? session.pendingList : null;
        const picked = list && idx >= 0 ? list[idx] : null;

        if (!picked) {
          ws.send(
            JSON.stringify({
              type: "selection_result",
              result: JSON.stringify({ success: false, message: "Please search for a member name first." }, null, 2),
            })
          );
          return;
        }

        const record = { ...picked };
        delete record.searchName;
        if (record.email === null || record.email === undefined || record.email === "") {
          record.email = "Not available";
        }

        session.pendingList = null;
        if (sessionStore) await sessionStore.markModified(currentSessionId);
        ws.send(
          JSON.stringify({
            type: "selection_result",
            result: JSON.stringify({ member_details: [record] }, null, 2),
          })
        );
      }
    });

    ws.on("close", () => {
      console.log(`[Session: ${currentSessionId}] Voice session ended`);
      if (filterWs) {
        filterWs.close();
        filterWs = null;
      }
      if (decoder) {
        try { decoder.delete(); } catch (e) { }
        decoder = null;
      }
    });
  });

  return wss;
}

module.exports = { createApp, createVoiceWss };
