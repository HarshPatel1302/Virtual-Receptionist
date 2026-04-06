require("dotenv").config();

const express = require("express");
const fs = require("fs");
const path = require("path");
const WebSocket = require("ws");
const multer = require("multer");

const { expandMembers, buildIndex, findMember } = require("./memberIndex");
const { buildResponse, handleNumberReply, getLLMResponse } = require("./responseBuilder");
const { TOOLS } = require("./toolRegistry");
const { executeTool } = require("./toolExecutor");

async function createApp(options = {}) {
  const app = express();
  app.use(express.json({ limit: "1mb" }));
  app.use(express.static(path.join(__dirname, "public")));

  const sessionStore = Object.create(null);
  const greetings = new Set(["hi", "hello", "hey", "help", "start"]);

  let data;
  if (options.data) {
    data = options.data;
  } else {
    try {
      const content = await fs.promises.readFile(path.join(__dirname, "member_details.json"), "utf8");
      data = JSON.parse(content);
    } catch (err) {
      console.error("Failed to load member data:", err);
      data = [];
    }
  }

  const expanded = expandMembers(data);
  buildIndex(expanded);

  const searchableCount = expanded.length;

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

  // --- Visitor Management Endpoints ---

  // Step 1: Upload photo
  app.post("/visitor/uploadFile", upload.single("file"), (req, res) => {
    if (!req.file) return res.status(400).json({ success: false, message: "No file" });
    res.json({ success: true, data: { file_path: `/uploads/${req.file.filename}` } });
  });

  // Step 2: Add Visitor entry
  app.post("/visitor/entry", (req, res) => {
    const { mobile_number } = req.body;
    const numStr = String(mobile_number);
    
    // Stricter Regex: Starts with 6-9, exactly 10 digits
    const isValidMobile = /^[6-9]\d{9}$/.test(numStr);
    
    // Check for obvious dummy sequences
    const isDummy = /^(.)\1{9}$/.test(numStr) || numStr === "1234567890";

    if (!isValidMobile || isDummy) {
      return res.status(400).json({ 
        success: false, 
        message: "Please provide a valid 10-digit mobile number starting with 6, 7, 8, or 9." 
      });
    }
    res.json({ status_code: 200, data: { visitor_id: Math.floor(Math.random() * 9000) + 1000 } });
  });

  // Step 3: Create Visitor Log
  app.post("/visitor/log", (req, res) => {
    res.json({ success: true, data: { visitor_log_id: Math.floor(Math.random() * 90000) + 10000 } });
  });

  // Step 4: Send FCM Notification
  app.post("/visitor/sendFcmNotification", (req, res) => {
    const { name } = req.body;
    let message = "Member has been notified. Please wait for approval.";
    if (name.toLowerCase().includes("vip")) message = "Visitor is always_allowed";
    if (name.toLowerCase().includes("auto")) message = "Member has set auto approval";
    res.json({ success: true, message });
  });

  app.post("/chat", async (req, res) => {
    const message = typeof req.body?.message === "string" ? req.body.message : "";
    const sessionId = typeof req.body?.sessionId === "string" ? req.body.sessionId : "default";

    if (!sessionStore[sessionId]) sessionStore[sessionId] = {};
    const session = sessionStore[sessionId];

    const trimmed = message.trim();

    if (/^[1-9]$/.test(trimmed)) {
      const reply = handleNumberReply(trimmed, session);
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
    return res.json({ reply: responseText });
  });

  app.get("/tools", (req, res) => {
    res.json({ tools: TOOLS });
  });

  app.post("/tool-execute", async (req, res) => {
    const toolName = typeof req.body?.toolName === "string" ? req.body.toolName : "";
    const params = req.body?.params && typeof req.body.params === "object" ? req.body.params : {};
    const sessionId = typeof req.body?.sessionId === "string" ? req.body.sessionId : "default";

    if (!sessionStore[sessionId]) sessionStore[sessionId] = {};
    const session = sessionStore[sessionId];

    const result = await executeTool(toolName, params, session);
    res.json(result);
  });

  app.get("/health", (req, res) => {
    res.json({ status: "ok", totalMembers: searchableCount });
  });

  return { app, searchableCount };
}

function createVoiceWss(options = {}) {
  const port = Number(process.env.WS_PORT) || 3001;
  const wss = new WebSocket.Server({ 
    port,
    host: '0.0.0.0' // Explicitly listen on all IPv4 interfaces
  });

  wss.on("connection", (ws) => {
    const session = {};

    ws.on("message", async (data) => {
      const message = JSON.parse(data);

      // Handle tool_call from frontend
      if (message.type === "tool_call") {
        const result = await executeTool(message.toolName, message.params, session);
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
    });
  });

  return wss;
}

module.exports = { createApp, createVoiceWss };
