const WebSocket = require("ws");
const OpusScript = require("opusscript");
const jwt = require("jsonwebtoken");
const { JWT_SECRET, ACCEPT_OPAQUE_TOKENS } = require("../config/env");
const { executeTool } = require("../domain/tools/executor");

function createVoiceWss(options = {}) {
  const port = Number(process.env.WS_PORT) || 3001;
  const host = process.env.WS_HOST || process.env.HOST || "127.0.0.1";
  const wss = new WebSocket.Server({ port, host });

  const sessionStore = options.sessionStore;

  wss.on("connection", (ws, req) => {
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
      if (!ACCEPT_OPAQUE_TOKENS) {
        console.warn("WS Authentication failed:", err.message);
        ws.close(1008, "Invalid token");
        return;
      }
      console.log("WS Authenticated (opaque token mode)");
    }

    let currentSessionId = "default-voice";
    let filterWs = null;
    let decoder = null;

    // --- DIARIZATION BYPASSED (Heavy Model Removal) ---
    // We always announce the client as the primary speaker; the heavyweight
    // Python audio filter has been retired from this stack.
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({
        type: "speaker_status",
        is_primary: true,
        speaker: "ALWAYS_PRIMARY",
      }));
    }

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

        if (filterWs?.readyState === WebSocket.OPEN) {
          filterWs.send(pcmBuffer);
        }
      }

      if (message.type === "reset_filter" && filterWs?.readyState === WebSocket.OPEN) {
        filterWs.send(JSON.stringify({ type: "reset_filter" }));
      }

      if (message.type === "transcript") {
        const icon = message.role === "user" ? "🗣️" : "🤖";
        console.log(`${icon} [${message.role.toUpperCase()}]: ${message.text}`);
      }

      if (message.type === "tool_call") {
        const result = await executeTool(message.toolName, message.params, session, sessionStore);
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
        try { decoder.delete(); } catch (e) { /* ignore */ }
        decoder = null;
      }
    });
  });

  return wss;
}

module.exports = { createVoiceWss };
