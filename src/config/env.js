const dotenv = require("dotenv");

// Load values from a local .env file if one exists (optional in local dev mode)
dotenv.config();

const nodeEnv = process.env.NODE_ENV || "development";
const requestedMode = (process.env.APP_MODE || "").trim().toLowerCase();

// Separate local development mode cleanly from production mode.
// Default to "local" when NODE_ENV is not "production" and APP_MODE isn't set.
const appMode = requestedMode || (nodeEnv === "production" ? "production" : "local");

if (appMode !== "local" && appMode !== "production") {
  throw new Error(
    `Invalid APP_MODE "${appMode}". Expected "local" or "production".`
  );
}

const port = Number.parseInt(process.env.PORT || "3000", 10);
if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT "${process.env.PORT}". Must be a positive number.`);
}

const hasFirebaseConfig = Boolean(
  process.env.FIREBASE_PROJECT_ID && process.env.FIREBASE_STORAGE_BUCKET
);
const hasGeminiConfig = Boolean(
  process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0
);

/**
 * Validated runtime configuration.
 * External secrets stay server-side and are never sent to the browser.
 */
const env = {
  port,
  nodeEnv,
  appMode,
  isLocalMode: appMode === "local",
  isProductionMode: appMode === "production",
  hasFirebaseConfig,
  hasGeminiConfig,
  firebaseProjectId: process.env.FIREBASE_PROJECT_ID || "",
  firebaseStorageBucket: process.env.FIREBASE_STORAGE_BUCKET || "",
  geminiApiKey: process.env.GEMINI_API_KEY || ""
};

module.exports = env;
