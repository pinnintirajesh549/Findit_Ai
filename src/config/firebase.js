const env = require("./env");

/**
 * Firebase integration boundary (Firestore + Cloud Storage).
 *
 * Stage 2 runs purely in local development mode, so Firebase is NOT connected yet.
 * Keeping this module separate lets us plug in `firebase-admin` in production
 * without rewriting our Express routes or frontend code.
 */
function getFirebaseStatus() {
  if (env.isLocalMode) {
    return {
      enabled: false,
      reason: "Running in local development mode."
    };
  }

  if (!env.hasFirebaseConfig) {
    return {
      enabled: false,
      reason: "Firebase environment variables are not configured yet."
    };
  }

  return {
    enabled: false,
    reason: "Firebase Admin SDK connection will be wired when production credentials are added."
  };
}

module.exports = { getFirebaseStatus };
