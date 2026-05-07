/**
 * Voice WebSocket relay — formerly legacy WS relay, now
 * in-tree under next-app/lib/server/. The custom server.js boots this
 * after Next.js prepare(), passing the shared sessionStore from the
 * server-state singleton.
 *
 * Logging:
 *   Every WS lifecycle event + every inbound and outbound frame is logged
 *   via the shared pino instance with a per-connection child-logger
 *   carrying { wsId, sessionId, remote }. Audio frames are summarised
 *   (length only — never the full base64 payload) to keep log volume
 *   manageable. Toggle with LOG_BODIES=false to skip per-frame info logs.
 *
 * Why CJS: this module imports CJS-only dependencies (opusscript) and
 * is consumed by `await import(...)` inside server.js, which interops
 * fine via Node's ESM↔CJS bridge. We dynamic-import the ESM logger to
 * preserve a single pino instance across the whole server.
 */
const WebSocket = require("ws");
const OpusScript = require("opusscript");
const jwt = require("jsonwebtoken");
const { JWT_SECRET, ACCEPT_OPAQUE_TOKENS } = require("./env.cjs");
const { executeTool } = require("./domain/tools/executor.cjs");

// Pino is ESM; we resolve it once at boot and reuse across connections.
let _logger = null;
async function getLogger() {
  if (_logger) return _logger;
  const mod = await import("./logger.js");
  _logger = mod.logger.child({ component: "voice-ws" });
  return _logger;
}

const LOG_BODIES = String(process.env.LOG_BODIES || "true").toLowerCase() !== "false";

let _wsCounter = 0;

function summariseFrame(message) {
  // Don't log the full base64 audio payload — just summarise. Other types
  // are small JSON and safe to include verbatim.
  if (message?.type === "audio") {
    return {
      type: "audio",
      mimeType: message.mimeType,
      audioBytes: typeof message.audio === "string" ? message.audio.length : null,
      sessionId: message.sessionId || null,
    };
  }
  if (message?.type === "tool_call") {
    return {
      type: "tool_call",
      toolName: message.toolName,
      params: message.params,
      callId: message.callId,
      sessionId: message.sessionId || null,
    };
  }
  if (message?.type === "selection") {
    return {
      type: "selection",
      number: message.number,
      sessionId: message.sessionId || null,
    };
  }
  if (message?.type === "transcript") {
    return {
      type: "transcript",
      role: message.role,
      text: typeof message.text === "string" ? message.text.slice(0, 500) : message.text,
    };
  }
  return message;
}

function summariseOutbound(parsed) {
  if (!parsed) return null;
  if (parsed.type === "tool_result") {
    return {
      type: "tool_result",
      toolName: parsed.toolName,
      callId: parsed.callId,
      // Keep the result envelope (success/multiple/count) but truncate
      // big nested payloads.
      result: typeof parsed.result === "string"
        ? parsed.result.slice(0, 2000) + (parsed.result.length > 2000 ? "…[truncated]" : "")
        : parsed.result,
    };
  }
  if (parsed.type === "selection_result") {
    return {
      type: "selection_result",
      resultBytes: typeof parsed.result === "string" ? parsed.result.length : null,
    };
  }
  return parsed;
}

function createVoiceWss(options = {}) {
  const port = Number(process.env.WS_PORT) || 3001;
  const host = process.env.WS_HOST || process.env.HOST || "127.0.0.1";
  const wss = new WebSocket.Server({ port, host });
  const sessionStore = options.sessionStore;

  wss.on("listening", async () => {
    const log = await getLogger();
    log.info({ port, host }, "ws:listening");
  });

  wss.on("connection", async (ws, req) => {
    const baseLog = await getLogger();
    const wsId = `ws_${Date.now().toString(36)}_${(++_wsCounter).toString(36)}`;
    const remote =
      req.socket?.remoteAddress
        ? `${req.socket.remoteAddress}:${req.socket.remotePort}`
        : "unknown";
    const log = baseLog.child({ wsId, remote });

    const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
    const token = url.searchParams.get("token");

    log.info({ url: url.pathname + url.search.replace(/token=[^&]+/, "token=[REDACTED]") }, "ws:connect:in");

    if (!token) {
      log.warn("ws:auth:missing-token");
      ws.close(1008, "Authentication required");
      return;
    }

    try {
      jwt.verify(token, JWT_SECRET);
      log.info("ws:auth:ok (jwt-verified)");
    } catch (err) {
      if (!ACCEPT_OPAQUE_TOKENS) {
        log.warn({ err: err.message }, "ws:auth:fail");
        ws.close(1008, "Invalid token");
        return;
      }
      log.info({ reason: err.message }, "ws:auth:ok (opaque-token mode)");
    }

    let currentSessionId = "default-voice";
    let filterWs = null;
    let decoder = null;

    // --- DIARIZATION BYPASSED (Heavy Model Removal) ---
    if (ws.readyState === WebSocket.OPEN) {
      const speakerMsg = { type: "speaker_status", is_primary: true, speaker: "ALWAYS_PRIMARY" };
      ws.send(JSON.stringify(speakerMsg));
      if (LOG_BODIES) log.debug({ frame: speakerMsg }, "ws:send");
    }

    try {
      decoder = new OpusScript(16000, 1, OpusScript.Application.VOIP);
    } catch (err) {
      log.warn({ err: err.message }, "ws:opusscript:init-failed");
    }

    ws.on("message", async (data) => {
      let message;
      try {
        message = JSON.parse(data);
      } catch (err) {
        log.warn({ err: err.message, bytes: data?.length }, "ws:recv:invalid-json");
        return;
      }
      let session = {};

      if (message.sessionId && sessionStore) {
        currentSessionId = message.sessionId;
        session = await sessionStore.get(currentSessionId);
      }

      if (LOG_BODIES) log.debug({ frame: summariseFrame(message), sessionId: currentSessionId }, "ws:recv");

      if (message.type === "audio") {
        let pcmBuffer = null;

        if (message.mimeType === "audio/opus" && decoder) {
          try {
            const opusBuffer = Buffer.from(message.audio, "base64");
            pcmBuffer = decoder.decode(opusBuffer);
          } catch (err) {
            log.error({ err: err.message }, "ws:opus:decode-error");
          }
        } else {
          pcmBuffer = Buffer.from(message.audio, "base64");
        }

        if (!pcmBuffer) return;

        if (filterWs?.readyState === WebSocket.OPEN) {
          filterWs.send(pcmBuffer);
        }
        return;
      }

      if (message.type === "reset_filter" && filterWs?.readyState === WebSocket.OPEN) {
        filterWs.send(JSON.stringify({ type: "reset_filter" }));
        return;
      }

      if (message.type === "transcript") {
        log.info({ role: message.role, text: message.text?.slice(0, 200) }, "ws:transcript");
        return;
      }

      if (message.type === "tool_call") {
        const t0 = Date.now();
        log.info(
          { toolName: message.toolName, params: message.params, callId: message.callId },
          "ws:tool_call:start"
        );
        let result;
        try {
          result = await executeTool(message.toolName, message.params, session, sessionStore);
          if (sessionStore) await sessionStore.markModified(currentSessionId);
          log.info(
            { toolName: message.toolName, callId: message.callId, durationMs: Date.now() - t0, success: result?.success },
            "ws:tool_call:done"
          );
        } catch (err) {
          log.error(
            { err: err.message, toolName: message.toolName, callId: message.callId, durationMs: Date.now() - t0 },
            "ws:tool_call:error"
          );
          result = { success: false, message: `Tool execution failed: ${err.message}` };
        }
        const out = { type: "tool_result", toolName: message.toolName, callId: message.callId, result };
        ws.send(JSON.stringify(out));
        if (LOG_BODIES) log.debug({ frame: summariseOutbound(out) }, "ws:send");
        return;
      }

      if (message.type === "selection") {
        const idx = Number(message.number) - 1;
        const list = Array.isArray(session.pendingList) ? session.pendingList : null;
        const picked = list && idx >= 0 ? list[idx] : null;

        if (!picked) {
          const out = {
            type: "selection_result",
            result: JSON.stringify({ success: false, message: "Please search for a member name first." }, null, 2),
          };
          ws.send(JSON.stringify(out));
          if (LOG_BODIES) log.debug({ frame: summariseOutbound(out) }, "ws:send");
          return;
        }

        const record = { ...picked };
        delete record.searchName;
        if (record.email === null || record.email === undefined || record.email === "") {
          record.email = "Not available";
        }

        session.pendingList = null;
        if (sessionStore) await sessionStore.markModified(currentSessionId);
        const out = { type: "selection_result", result: JSON.stringify({ member_details: [record] }, null, 2) };
        ws.send(JSON.stringify(out));
        log.info({ pickedMember: record.name, idx, sessionId: currentSessionId }, "ws:selection:resolved");
        if (LOG_BODIES) log.debug({ frame: summariseOutbound(out) }, "ws:send");
        return;
      }

      // Unknown type — log so we can spot client drift early.
      log.warn({ type: message.type, keys: Object.keys(message) }, "ws:recv:unknown-type");
    });

    ws.on("error", (err) => {
      log.error({ err: err.message }, "ws:error");
    });

    ws.on("close", (code, reason) => {
      log.info(
        { code, reason: reason?.toString?.() || "", sessionId: currentSessionId },
        "ws:close"
      );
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
