const { findMember } = require("../../domain/members/memberIndex");
const { buildResponse, handleNumberReply, getLLMResponse } = require("../../domain/chat/responseBuilder");
const { TOOLS } = require("../../domain/tools/registry");
const { executeTool } = require("../../domain/tools/executor");
const { authenticateToken } = require("../middleware/auth");

const GREETINGS = new Set(["hi", "hello", "hey", "help", "start"]);

const PRIYA_GREETING = `Hello! 👋 I am Priya, your CyberOne Assistant. I can help 
    you with visitor registration.`;

function buildChatRoutes(app, deps) {
  const { sessionStore } = deps;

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
      return res.json({ reply: PRIYA_GREETING });
    }

    const lower = trimmed.toLowerCase();
    if (GREETINGS.has(lower)) {
      return res.json({ reply: PRIYA_GREETING });
    }

    if (trimmed.length < 3) {
      return res.json({ reply: "Please enter at least 3 characters." });
    }

    const findResult = findMember(trimmed);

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
    const result = await executeTool(toolName, params, session, sessionStore);
    await sessionStore.markModified(sessionId);
    res.json(result);
  });
}

module.exports = { buildChatRoutes };
