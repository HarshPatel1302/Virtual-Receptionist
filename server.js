require("dotenv").config();
const { createApp, createVoiceWss } = require("./serverApp");

async function startServer() {
  try {
    const { app, searchableCount, sessionStore } = await createApp();
    console.log(`Virtual Assistant index built: ${searchableCount} searchable entries`);

    if (require.main === module) {
      const PORT = Number(process.env.PORT) || 3000;
      app.listen(PORT, () => {
        console.log(`Server listening on port ${PORT}`);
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
