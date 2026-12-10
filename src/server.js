const env = require("./config/env");
const { createApp } = require("./appFactory");

const app = createApp();

// Listen on 0.0.0.0 so both localhost and Cloud Run containers can reach the server
const server = app.listen(env.port, "0.0.0.0", () => {
  console.log("--------------------------------------------------");
  console.log("FindIt AI server is running");
  console.log(`URL:      http://localhost:${env.port}`);
  console.log(`Mode:     ${env.appMode.toUpperCase()}`);
  console.log(
    `AI:       ${
      env.hasGeminiConfig
        ? "Gemini API key detected"
        : "Not configured (rule-based mode)"
    }`
  );
  console.log("--------------------------------------------------");
});

function shutdown(signal) {
  console.log(`Received ${signal}. Shutting down FindIt AI server cleanly...`);
  server.close(() => {
    process.exit(0);
  });
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

module.exports = server;
