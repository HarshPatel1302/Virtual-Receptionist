const { handlers } = require("./apiHandlers/index");

async function executeTool(toolName, params, session) {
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
    const result = await handler(params, session);
    const duration = Date.now() - startTime;
    console.log(`Tool ${toolName} completed in 
                 ${duration}ms`);
    return result;
  } catch (error) {
    console.error(`Tool ${toolName} failed:`, error);
    return {
      success: false,
      message: "Something went wrong. Please try again.",
    };
  }
}

module.exports = { executeTool };

