const { handleFindMember } = require("./handlers/findMember.cjs");
const { handleRegisterVisitor } = require("./handlers/registerVisitor.cjs");
const { handleUpdateVisitorInfo } = require("./handlers/updateVisitorInfo.cjs");

const handlers = {
  find_member: handleFindMember,
  register_visitor: handleRegisterVisitor,
  update_visitor_info: handleUpdateVisitorInfo,
};

async function executeTool(toolName, params, session, sessionStore) {
  console.log(`Tool called: ${toolName}`, params);

  const handler = handlers[toolName];

  if (!handler) {
    return {
      success: false,
      message: `Unknown tool: ${toolName}. 
                This feature is not available yet.`,
    };
  }

  try {
    const startTime = Date.now();
    const result = await handler(params, session, sessionStore);
    const duration = Date.now() - startTime;
    console.log(`[Tool-Executor] ${toolName} finished in ${duration}ms. Success: ${result.success}`);
    return result;
  } catch (error) {
    console.error(`Tool ${toolName} failed:`, error);
    return {
      success: false,
      message: "Something went wrong. Please try again.",
    };
  }
}

module.exports = { executeTool, handlers };
