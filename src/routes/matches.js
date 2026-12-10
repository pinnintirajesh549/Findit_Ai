const express = require("express");
const { DEFAULT_MIN_SCORE, findMatches } = require("../services/aiService");

function parseMinScore(rawValue) {
  if (rawValue === undefined || rawValue === null || rawValue === "") {
    return { valid: true, value: DEFAULT_MIN_SCORE };
  }

  const parsed = Number(rawValue);
  if (Number.isNaN(parsed) || parsed < 0 || parsed > 100) {
    return {
      valid: false,
      error: "minScore must be a number between 0 and 100."
    };
  }

  return { valid: true, value: Math.round(parsed) };
}

function parseItemId(rawValue) {
  if (rawValue === undefined || rawValue === null || rawValue === "") {
    return { valid: true, value: null };
  }

  if (typeof rawValue !== "string" || rawValue.trim().length > 100) {
    return {
      valid: false,
      error: "itemId must be a valid string identifier."
    };
  }

  return { valid: true, value: rawValue.trim() };
}

/**
 * Creates the /api/matches router for comparing Lost and Found item reports.
 */
function createMatchesRouter(options = {}) {
  const router = express.Router();

  // GET /api/matches?itemId=...&minScore=...
  router.get("/", async (req, res, next) => {
    try {
      const itemIdResult = parseItemId(req.query.itemId);
      if (!itemIdResult.valid) {
        return res.status(400).json({ error: itemIdResult.error });
      }

      const minScoreResult = parseMinScore(req.query.minScore);
      if (!minScoreResult.valid) {
        return res.status(400).json({ error: minScoreResult.error });
      }

      const result = await findMatches({
        ...options,
        itemId: itemIdResult.value,
        minScore: minScoreResult.value
      });

      return res.status(200).json(result);
    } catch (err) {
      if (err.status === 404) {
        return res.status(404).json({ error: err.message });
      }
      return next(err);
    }
  });

  // POST /api/matches/find — Trigger matching for all items or a specific itemId
  router.post("/find", async (req, res, next) => {
    try {
      const body = req.body && typeof req.body === "object" ? req.body : {};

      const itemIdResult = parseItemId(body.itemId);
      if (!itemIdResult.valid) {
        return res.status(400).json({ error: itemIdResult.error });
      }

      const minScoreResult = parseMinScore(body.minScore);
      if (!minScoreResult.valid) {
        return res.status(400).json({ error: minScoreResult.error });
      }

      const result = await findMatches({
        ...options,
        itemId: itemIdResult.value,
        minScore: minScoreResult.value
      });

      return res.status(200).json(result);
    } catch (err) {
      if (err.status === 404) {
        return res.status(404).json({ error: err.message });
      }
      return next(err);
    }
  });

  return router;
}

module.exports = { createMatchesRouter };
