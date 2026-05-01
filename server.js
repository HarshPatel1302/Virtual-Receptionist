require("dotenv").config();
const { createApp, createVoiceWss } = require("./backend/src/serverApp");

async function startServer() {
  try {
    const { app, searchableCount, sessionStore } = await createApp();
    console.log(`Virtual Assistant index built: ${searchableCount} searchable entries`);

    if (require.main === module) {
      const PORT = Number(process.env.PORT) || 3000;
      const HOST = process.env.HOST || "127.0.0.1";
      app.listen(PORT, HOST, () => {
        console.log(`Server listening on http://${HOST}:${PORT}`);
      });

      createVoiceWss({ sessionStore });
    }
    return app;
  } catch (error) {
    console.error("Failed to start server:", error);
    process.exit(1);
  }
}

const appPromise = startServer();

module.exports = { appPromise };
