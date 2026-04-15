require("dotenv").config();

const express = require("express");
const fs = require("fs");
const path = require("path");
const WebSocket = require("ws");
const multer = require("multer");
const OpusScript = require("opusscript");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");

const JWT_SECRET = process.env.JWT_SECRET || "one-stream-secret-key-2026";

const { expandMembers, buildIndex, findMember } = require("./memberIndex");
const { buildResponse, handleNumberReply, getLLMResponse } = require("./responseBuilder");
const { TOOLS } = require("./toolRegistry");
const { executeTool } = require("./toolExecutor");
const SessionStore = require("./sessionStore");
const VisitorLogStore = require("./visitorLogStore");

// Middleware to verify JWT
const authenticateToken = (req, res, next) => {
  const authHeader = req.headers["authorization"];
  const token = authHeader && authHeader.split(" ")[1];
  if (!token) return res.status(401).json({ success: false, message: "Access denied. No token provided." });

  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) return res.status(403).json({ success: false, message: "Invalid or expired token." });
    req.user = user;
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
    you with visitor registration. Please tell me who you 
    are here to visit.`,
      });
    }

    const lower = trimmed.toLowerCase();
    if (greetings.has(lower)) {
      return res.json({
        reply: `Hello! 👋 I am Priya, your CyberOne Assistant. I can help 
    you with visitor registration. Please tell me who you 
    are here to visit.`,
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

  app.post("/tool-execute", async (req, res) => {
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

  app.post("/reload-data", async (req, res) => {
    try {
      const count = await reloadMemberData();
      res.json({ success: true, totalMembers: count, message: "Member data reloaded successfully." });
    } catch (err) {
      console.error("Reload failed:", err);
      res.status(500).json({ success: false, message: "Failed to reload member data." });
    }
  });

  app.post("/session/cleanup", async (req, res) => {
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
  const wss = new WebSocket.Server({ 
    port,
    host: '0.0.0.0'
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
      console.warn("WS Authentication failed:", err.message);
      ws.close(1008, "Invalid token");
      return;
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
        } catch (e) {}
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
        try { decoder.delete(); } catch(e){}
        decoder = null;
      }
    });
  });

  return wss;
}

module.exports = { createApp, createVoiceWss };
