require("dotenv").config();

const express = require("express");
const fs = require("fs");
const path = require("path");
const WebSocket = require("ws");
const multer = require("multer");
const OpusScript = require("opusscript");

const { expandMembers, buildIndex, findMember } = require("./memberIndex");
const { buildResponse, handleNumberReply, getLLMResponse } = require("./responseBuilder");
const { TOOLS } = require("./toolRegistry");
const { executeTool } = require("./toolExecutor");
const SessionStore = require("./sessionStore");
const VisitorLogStore = require("./visitorLogStore");

async function createApp(options = {}) {
  const app = express();
  app.use(express.json({ limit: "1mb" }));
  app.use(express.static(path.join(__dirname, "public")));

  const sessionsPath = options.sessionsPath || (process.env.NODE_ENV === "test" ? null : path.join(__dirname, "sessions.json"));
  const sessionStore = new SessionStore({ 
    filePath: sessionsPath,
    saveDelay: process.env.NODE_ENV === "test" ? 0 : 5000
  });
  if (sessionsPath) await sessionStore.load();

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

  // --- Mock Auth & API Prefix for Local Testing ---
  const apiRouter = express.Router();
  
  apiRouter.post("/login", (req, res) => {
    console.log("Mock login for user:", req.body.username);
    res.json({
      success: true,
      token: "mock-token-123456789",
      message: "Logged in successfully to local mock backend"
    });
  });

  // Re-use existing handlers for /api prefix
  const handleEntry = (req, res) => {
    const { mobile_number, name } = req.body;
    const numStr = String(mobile_number);
    const isValidMobile = /^[6-9]\d{9}$/.test(numStr);
    const isDummy = /^(.)\1{9}$/.test(numStr) || numStr === "1234567890";
    if (!isValidMobile || isDummy) return res.status(400).json({ success: false, message: "Please provide a valid 10-digit mobile number starting with 6, 7, 8, or 9." });
    const existing = visitorLogStore.findToday(numStr);
    if (existing) return res.json({ status_code: 200, data: { visitor_id: existing.visitor_id, already_registered: true, file_path: existing.file_path } });
    if (pendingRegistrations.has(numStr)) return res.json({ status_code: 200, data: { visitor_id: pendingRegistrations.get(numStr) } });
    const newVisitorId = Math.floor(Math.random() * 9000) + 1000;
    pendingRegistrations.set(numStr, newVisitorId);
    setTimeout(() => pendingRegistrations.delete(numStr), process.env.NODE_ENV === "test" ? 10 : 30000);
    res.json({ status_code: 200, data: { visitor_id: newVisitorId } });
  };

  const handleLog = async (req, res) => {
    const { visitor_id, mobile_number, name, visitor_image, member_details } = req.body;
    const numStr = String(mobile_number);
    const existing = visitorLogStore.findToday(numStr);
    if (existing) return res.json({ success: true, data: { visitor_log_id: existing.visitor_log_id, already_logged: true } });
    const visitor_log_id = Math.floor(Math.random() * 90000) + 10000;
    await visitorLogStore.addEntry({ visitor_id, visitor_log_id, mobile: numStr, name, file_path: visitor_image, member_id: member_details?.[0]?.member_ids });
    pendingRegistrations.delete(numStr);
    res.json({ success: true, data: { visitor_log_id } });
  };

  const handleFcm = (req, res) => {
    const { name } = req.body;
    let message = "Member has been notified. Please wait for approval.";
    if (name.toLowerCase().includes("vip")) message = "Visitor is always_allowed";
    if (name.toLowerCase().includes("auto")) message = "Member has set auto approval";
    res.json({ success: true, message });
  };

  apiRouter.post("/visitor/uploadFile", upload.single("file"), (req, res) => {
    if (!req.file) return res.status(400).json({ success: false, message: "No file" });
    res.json({ success: true, data: { file_path: `/uploads/${req.file.filename}` } });
  });
  apiRouter.post("/visitor/entry", handleEntry);
  apiRouter.post("/visitor/log", handleLog);
  apiRouter.post("/visitor/sendFcmNotification", handleFcm);

  app.use("/api", apiRouter);

  // --- Visitor Management Endpoints (Original) ---

  // Step 1: Upload photo
  app.post("/visitor/uploadFile", upload.single("file"), (req, res) => {
    if (!req.file) return res.status(400).json({ success: false, message: "No file" });
    res.json({ success: true, data: { file_path: `/uploads/${req.file.filename}` } });
  });

  // Step 2: Add Visitor entry
  app.post("/visitor/entry", handleEntry);

  // Step 3: Create Visitor Log
  app.post("/visitor/log", handleLog);

  // Step 4: Send FCM Notification
  app.post("/visitor/sendFcmNotification", handleFcm);


  app.post("/chat", async (req, res) => {
    const message = typeof req.body?.message === "string" ? req.body.message : "";
    const sessionId = typeof req.body?.sessionId === "string" ? req.body.sessionId : "default";

    const session = sessionStore.get(sessionId);

    const trimmed = message.trim();

    if (/^[1-9]$/.test(trimmed)) {
      const reply = handleNumberReply(trimmed, session);
      sessionStore.markModified(sessionId);
      return res.json({ reply });
    }

    if (!trimmed) {
      return res.json({
        reply: `Hello! 👋 I am the Greenscape Security Assistant. I can help 
    you with visitor registration. Please tell me who you 
    are here to visit.`,
      });
    }

    const lower = trimmed.toLowerCase();
    if (greetings.has(lower)) {
      return res.json({
        reply: `Hello! 👋 I am the Greenscape Security Assistant. I can help 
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
    sessionStore.markModified(sessionId);
    return res.json({ reply: responseText });
  });

  app.get("/tools", (req, res) => {
    res.json({ tools: TOOLS });
  });

  app.post("/tool-execute", async (req, res) => {
    const toolName = typeof req.body?.toolName === "string" ? req.body.toolName : "";
    const params = req.body?.params && typeof req.body.params === "object" ? req.body.params : {};
    const sessionId = typeof req.body?.sessionId === "string" ? req.body.sessionId : "default";

    const session = sessionStore.get(sessionId);

    const result = await executeTool(toolName, params, session);
    sessionStore.markModified(sessionId);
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

  app.post("/session/cleanup", (req, res) => {
    const { sessionId } = req.body;
    if (sessionId) {
      sessionStore.destroy(sessionId);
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

  // --- CONNECT TO PYTHON DIARIZATION FILTER ---
  let filterWs = null;
  function connectToFilter() {
    filterWs = new WebSocket("ws://localhost:5001");
    filterWs.on("open", () => console.log("Connected to Python Audio Filter"));
    filterWs.on("error", (err) => console.warn("Filter connection failed (is diarization_filter.py running?):", err.message));
    filterWs.on("close", () => {
        console.log("Filter disconnected, retrying in 5s...");
        setTimeout(connectToFilter, 5000);
    });
  }
  connectToFilter();

  wss.on("connection", (ws) => {
    let currentSessionId = "default-voice";
    
    // Initialize Opus Decoder for this connection
    let decoder = null;
    try {
      decoder = new OpusScript(16000, 1, OpusScript.Application.VOIP);
    } catch (err) {
      console.warn("Could not init OpusScript on server:", err.message);
    }

    // Handle message from the Python Filter back to THIS specific browser connection
    const filterMessageHandler = (filterMsg) => {
      try {
        const filterData = JSON.parse(filterMsg);
        if (filterData.type === "filtered_audio" && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({
            type: "filtered_audio",
            audio: filterData.audio,
            is_primary: true
          }));
        }
      } catch (e) {
        console.error("Error parsing filter message:", e);
      }
    };

    if (filterWs) {
      filterWs.on("message", filterMessageHandler);
    }

    ws.on("message", async (data) => {
      const message = JSON.parse(data);
      let session = {};

      if (message.sessionId && sessionStore) {
        currentSessionId = message.sessionId;
        session = sessionStore.get(currentSessionId);
      }

      // Re-attach filter listener to ensure we use the current connection
      if (filterWs) {
        filterWs.removeListener("message", filterMessageHandler);
        filterWs.on("message", filterMessageHandler);
      }

      // --- HANDLE AUDIO RELAY TO FILTER ---
      if (message.type === "audio") {
        let audioToForward = message.audio;
        
        // If audio is compressed as Opus, decode it back to PCM for the filter/Gemini
        if (message.mimeType === "audio/opus" && decoder) {
            try {
                const opusBuffer = Buffer.from(message.audio, "base64");
                const pcmBuffer = decoder.decode(opusBuffer);
                audioToForward = pcmBuffer.toString("base64");
            } catch (err) {
                console.error("Opus Server Decoding Error:", err);
            }
        }

        if (filterWs?.readyState === WebSocket.OPEN) {
            filterWs.send(JSON.stringify({
                type: "audio",
                audio: audioToForward,
                sessionId: currentSessionId
            }));
        } else {
            // FALLBACK: If filter is down, send directly back to browser as "filtered_audio"
            // This ensures Gemini still works even if the Python script is not running.
            ws.send(JSON.stringify({
                type: "filtered_audio",
                audio: audioToForward,
                is_primary: true,
                speaker: "FALLBACK_PCM"
            }));
        }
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
        if (sessionStore) sessionStore.markModified(currentSessionId);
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
        if (sessionStore) sessionStore.markModified(currentSessionId);
        ws.send(
          JSON.stringify({
            type: "selection_result",
            result: JSON.stringify({ member_details: [record] }, null, 2),
          })
        );
    }
  });

    ws.on("close", () => {
      console.log("Voice session ended");
      if (filterWs) {
        filterWs.removeListener("message", filterMessageHandler);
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
