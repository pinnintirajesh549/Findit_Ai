const express = require("express");
const { createRateLimiter } = require("../middleware/rateLimit");
const {
  getVerificationQuestions,
  createClaim,
  listPublicClaims,
  inspectClaimForReviewer,
  updateClaimStatus,
  confirmRecovery
} = require("../services/claimService");

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{3,80}$/;

/**
 * Creates the /api/claims router for ownership verification & recovery workflow.
 */
function createClaimsRouter(options = {}) {
  const router = express.Router();
  const authRateLimiter = createRateLimiter(
    options.authRateLimit || { windowMs: 60 * 1000, maxRequests: 30 }
  );

  function extractReviewerCode(req) {
    const headerCode = req.get("x-reviewer-code");
    const bodyCode =
      req.body && typeof req.body.reviewerCode === "string"
        ? req.body.reviewerCode
        : "";
    return headerCode || bodyCode || "";
  }

  // GET /api/claims — List public claim summaries
  router.get("/", async (req, res, next) => {
    try {
      const claims = await listPublicClaims(
        {
          foundItemId: req.query.foundItemId,
          status: req.query.status
        },
        options
      );
      return res.status(200).json({ count: claims.length, claims });
    } catch (err) {
      return next(err);
    }
  });

  // GET /api/claims/questions?foundItemId=... — Safe verification prompts (no private clues leaked)
  router.get("/questions", async (req, res, next) => {
    try {
      const result = await getVerificationQuestions(
        req.query.foundItemId,
        options
      );
      return res.status(200).json(result);
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({ error: err.message });
      }
      return next(err);
    }
  });

  // POST /api/claims — Submit a new ownership claim
  router.post("/", async (req, res, next) => {
    try {
      const result = await createClaim(req.body, options);
      return res.status(201).json({
        message:
          "Ownership claim submitted! Save your claimant code to confirm recovery once approved.",
        claim: result.claim,
        claimantCode: result.claimantCode
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          error: err.message,
          errors: err.errors || {}
        });
      }
      return next(err);
    }
  });

  // POST /api/claims/:id/inspect — Authorized human-reviewer view of private clues & answers
  router.post("/:id/inspect", authRateLimiter, async (req, res, next) => {
    try {
      if (!VALID_ID_REGEX.test(req.params.id)) {
        return res.status(400).json({ error: "Invalid claim ID format." });
      }
      const reviewerCode = extractReviewerCode(req);
      const packet = await inspectClaimForReviewer(
        req.params.id,
        reviewerCode,
        options
      );
      return res.status(200).json(packet);
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({ error: err.message });
      }
      return next(err);
    }
  });

  // PATCH /api/claims/:id/status — Authorized reviewer updates Pending/Under Review/Approved/Rejected
  router.patch("/:id/status", authRateLimiter, async (req, res, next) => {
    try {
      if (!VALID_ID_REGEX.test(req.params.id)) {
        return res.status(400).json({ error: "Invalid claim ID format." });
      }
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const claim = await updateClaimStatus(
        req.params.id,
        {
          status: body.status,
          reviewerNote: body.reviewerNote,
          reviewerCode: extractReviewerCode(req)
        },
        options
      );
      return res.status(200).json({
        message: `Claim status updated to ${claim.status}.`,
        claim
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({ error: err.message });
      }
      return next(err);
    }
  });

  // POST /api/claims/:id/recover — Confirm recovery after Approved status
  router.post("/:id/recover", authRateLimiter, async (req, res, next) => {
    try {
      if (!VALID_ID_REGEX.test(req.params.id)) {
        return res.status(400).json({ error: "Invalid claim ID format." });
      }
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const result = await confirmRecovery(
        req.params.id,
        {
          reviewerCode: extractReviewerCode(req),
          claimantCode: body.claimantCode
        },
        options
      );
      return res.status(200).json({
        message: "Item recovery confirmed! Item status is now Recovered.",
        claim: result.claim,
        recoveredItemIds: result.recoveredItemIds
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({ error: err.message });
      }
      return next(err);
    }
  });

  return router;
}

module.exports = { createClaimsRouter };
