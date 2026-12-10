const express = require("express");
const env = require("../config/env");

const router = express.Router();

/**
 * GET /api/health
 * Reports server health and honest status of connected services.
 * Never claims an external AI or cloud database is connected when it is not.
 */
router.get("/", (req, res) => {
  const usingFirestore = env.isProductionMode && env.hasFirebaseConfig;

  res.status(200).json({
    status: "ok",
    service: "FindIt AI",
    mode: env.appMode,
    integrations: {
      database: usingFirestore ? "firestore-ready" : "local-dev-mode",
      storage: usingFirestore ? "firebase-storage-ready" : "local-dev-mode",
      ai: env.hasGeminiConfig
        ? "gemini-configured"
        : "not-configured (rule-based matching mode)"
    },
    timestamp: new Date().toISOString()
  });
});

module.exports = router;
