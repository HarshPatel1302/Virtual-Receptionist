/**
 * Public entry point for the backend module.
 *
 * Re-exports `createApp` and `createVoiceWss` so the root `server.js`
 * can keep importing from a single, stable path.
 */
const { createApp } = require("./app");
const { createVoiceWss } = require("./ws/voiceServer");

module.exports = { createApp, createVoiceWss };
