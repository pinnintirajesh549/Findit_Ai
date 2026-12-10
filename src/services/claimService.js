const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const env = require("../config/env");
const { resolveDataDir } = require("./storageService");
const { getRawItemById, updateItemStatus } = require("./itemService");
const { withFileLock, writeJsonAtomic } = require("../utils/fileLock");

const CLAIM_STATUSES = ["Pending", "Under Review", "Approved", "Rejected"];
const ACTIVE_CLAIM_STATUSES = new Set(["Pending", "Under Review", "Approved"]);
const LOCAL_DEV_REVIEWER_CODE = "FINDIT-REVIEW-2026";

function getClaimsFilePath(dataDir) {
  return path.join(resolveDataDir(dataDir), "claims.json");
}

function resolveReviewerCode(options = {}) {
  if (typeof options.reviewerCode === "string" && options.reviewerCode.trim()) {
    return options.reviewerCode.trim();
  }
  if (process.env.REVIEWER_CODE && process.env.REVIEWER_CODE.trim()) {
    return process.env.REVIEWER_CODE.trim();
  }
  if (env.isLocalMode) {
    return LOCAL_DEV_REVIEWER_CODE;
  }
  return "";
}

function safeEqualStrings(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const hashA = crypto.createHash("sha256").update(a).digest();
  const hashB = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function verifyReviewerAuthorization(providedCode, options = {}) {
  const expected = resolveReviewerCode(options);
  const supplied = typeof providedCode === "string" ? providedCode.trim() : "";

  if (!supplied) {
    const err = new Error(
      "Reviewer authorization code is required to perform this action."
    );
    err.status = 401;
    throw err;
  }

  if (!expected || !safeEqualStrings(supplied, expected)) {
    const err = new Error(
      "Unauthorized: invalid reviewer authorization code."
    );
    err.status = 403;
    throw err;
  }
}

async function readAllRawClaims(options = {}) {
  if (env.isProductionMode && env.hasFirebaseConfig) {
    throw new Error(
      "Firestore claims persistence is not yet enabled; run in local mode for Stage 5."
    );
  }

  const filePath = getClaimsFilePath(options.dataDir);
  try {
    const raw = await fs.readFile(filePath, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    if (err.code === "ENOENT") {
      return [];
    }
    throw err;
  }
}

async function writeAllRawClaims(claims, options = {}) {
  const filePath = getClaimsFilePath(options.dataDir);
  await writeJsonAtomic(filePath, claims);
}

/**
 * Converts a stored claim record into a safe public summary.
 * NEVER exposes claimantContact, claimantCode, private answers, or item clues.
 */
function toPublicClaim(record) {
  if (!record) return null;

  return {
    id: record.id,
    foundItemId: record.foundItemId,
    lostItemId: record.lostItemId || null,
    itemName: record.itemName,
    claimantName: record.claimantName,
    status: record.status,
    reviewerNote: record.reviewerNote || "",
    recoveryConfirmed: Boolean(record.recoveryConfirmed),
    recoveredAt: record.recoveredAt || null,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt
  };
}

/**
 * Generates safe, non-leaking verification questions based on which private
 * clues exist on the Found item. Never exposes any private clue text.
 */
async function getVerificationQuestions(foundItemId, options = {}) {
  if (typeof foundItemId !== "string" || !foundItemId.trim()) {
    const err = new Error("foundItemId is required.");
    err.status = 400;
    throw err;
  }

  const foundItem = await getRawItemById(foundItemId.trim(), options);
  if (!foundItem) {
    const err = new Error("Found item report not found.");
    err.status = 404;
    throw err;
  }

  if (foundItem.reportType !== "found") {
    const err = new Error("Ownership claims can only be submitted for Found items.");
    err.status = 400;
    throw err;
  }

  const priv = foundItem.private || {};
  const hasExactLocation = Boolean(priv.exactLocation && priv.exactLocation.trim());
  const hasPrivateDetails = Boolean(priv.privateDetails && priv.privateDetails.trim());

  const questions = [
    {
      id: "identifyingDetails",
      label:
        "Describe unique identifying marks, serial number, wallpaper, stickers, or contents not shown publicly.",
      required: true
    }
  ];

  if (hasExactLocation) {
    questions.push({
      id: "exactLocationAnswer",
      label:
        "Where specifically did you lose this item (exact spot, room, bench, or landmark)?",
      required: true
    });
  }

  if (hasPrivateDetails) {
    questions.push({
      id: "additionalProof",
      label:
        "Provide any extra hidden detail or proof of ownership (contents inside, engraving, or purchase detail).",
      required: false
    });
  }

  return {
    foundItemId: foundItem.id,
    itemName: foundItem.itemName,
    approximateLocation: foundItem.approximateLocation,
    itemStatus: foundItem.status,
    hasPrivateClues: hasExactLocation || hasPrivateDetails,
    questions
  };
}

function cleanText(value) {
  return typeof value === "string" ? value.trim() : "";
}

function tokenizeClues(text) {
  if (typeof text !== "string") return [];
  return Array.from(
    new Set(
      text
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length >= 3)
    )
  );
}

/**
 * Computes a server-side keyword hint for the human reviewer ONLY.
 * Never exposed publicly and never auto-approves ownership.
 */
function evaluateClueComparisonForReviewer(foundItem, answers) {
  const priv = foundItem.private || {};
  const clueText = `${priv.privateDetails || ""} ${priv.exactLocation || ""}`.trim();
  const answerText = [
    answers.identifyingDetails,
    answers.exactLocationAnswer,
    answers.additionalProof
  ]
    .filter(Boolean)
    .join(" ");

  if (!clueText) {
    return {
      clueComparisonLevel: "No Private Clues Recorded",
      matchedKeywordCount: 0,
      note: "Reporter did not enter hidden clues; manual review required."
    };
  }

  const clueTokens = tokenizeClues(clueText);
  const answerTokens = tokenizeClues(answerText);
  const matches = clueTokens.filter((token) => answerTokens.includes(token));
  const ratio = clueTokens.length > 0 ? matches.length / clueTokens.length : 0;

  let level = "Low Match";
  if (ratio >= 0.45 || matches.length >= 3) {
    level = "Strong Keyword Overlap";
  } else if (matches.length >= 1) {
    level = "Partial Keyword Overlap";
  }

  return {
    clueComparisonLevel: level,
    matchedKeywordCount: matches.length,
    totalPrivateKeywords: clueTokens.length,
    note: "Hint for human reviewer only — ownership is never confirmed automatically."
  };
}

function validateClaimPayload(body = {}) {
  const errors = {};

  const foundItemId = cleanText(body.foundItemId);
  if (!foundItemId) {
    errors.foundItemId = "Please select a Found item to claim.";
  }

  const lostItemId = cleanText(body.lostItemId);
  const claimantName = cleanText(body.claimantName);
  if (claimantName.length < 2 || claimantName.length > 80) {
    errors.claimantName = "Your name must be between 2 and 80 characters.";
  }

  const claimantContact = cleanText(body.claimantContact);
  if (claimantContact.length < 5 || claimantContact.length > 120) {
    errors.claimantContact =
      "Please enter a valid private contact email or phone (5–120 characters).";
  }

  const answers =
    body.answers && typeof body.answers === "object" ? body.answers : {};
  const identifyingDetails = cleanText(answers.identifyingDetails);
  if (identifyingDetails.length < 5 || identifyingDetails.length > 500) {
    errors.identifyingDetails =
      "Please provide at least 5 characters describing identifying details.";
  }

  const exactLocationAnswer = cleanText(answers.exactLocationAnswer);
  if (exactLocationAnswer.length > 250) {
    errors.exactLocationAnswer =
      "Exact location answer must be 250 characters or fewer.";
  }

  const additionalProof = cleanText(answers.additionalProof);
  if (additionalProof.length > 500) {
    errors.additionalProof = "Additional proof must be 500 characters or fewer.";
  }

  if (Object.keys(errors).length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    errors: {},
    data: {
      foundItemId,
      lostItemId: lostItemId || null,
      claimantName,
      claimantContact,
      answers: {
        identifyingDetails,
        exactLocationAnswer,
        additionalProof
      }
    }
  };
}

/**
 * Submits a new ownership claim for a Found item (optionally linked to a Lost item).
 * Enforces duplicate-claim checks and protects private item clues.
 */
async function createClaim(body, options = {}) {
  const validation = validateClaimPayload(body);
  if (!validation.valid) {
    const err = new Error("Please fix the highlighted claim errors.");
    err.status = 400;
    err.errors = validation.errors;
    throw err;
  }

  const {
    foundItemId,
    lostItemId,
    claimantName,
    claimantContact,
    answers
  } = validation.data;

  const foundItem = await getRawItemById(foundItemId, options);
  if (!foundItem) {
    const err = new Error("Found item report not found.");
    err.status = 404;
    throw err;
  }

  if (foundItem.reportType !== "found") {
    const err = new Error("Claims can only be submitted against Found items.");
    err.status = 400;
    throw err;
  }

  if (foundItem.status === "Recovered") {
    const err = new Error("This item has already been marked as Recovered.");
    err.status = 409;
    throw err;
  }

  // If Found item has private exactLocation, require the claimant to answer it
  const priv = foundItem.private || {};
  if (
    priv.exactLocation &&
    priv.exactLocation.trim() &&
    !answers.exactLocationAnswer
  ) {
    const err = new Error(
      "Please answer the exact location verification question."
    );
    err.status = 400;
    err.errors = {
      exactLocationAnswer:
        "Please answer where specifically you believe you lost this item."
    };
    throw err;
  }

  if (lostItemId) {
    const lostItem = await getRawItemById(lostItemId, options);
    if (!lostItem) {
      const err = new Error("Linked Lost item report not found.");
      err.status = 404;
      throw err;
    }
    if (lostItem.reportType !== "lost") {
      const err = new Error("Linked item must be a Lost item report.");
      err.status = 400;
      throw err;
    }
    if (lostItem.status === "Recovered") {
      const err = new Error("This Lost item report is already marked Recovered.");
      err.status = 409;
      throw err;
    }
  }

  const filePath = getClaimsFilePath(options.dataDir);
  const { createdClaim, claimantCode } = await withFileLock(
    filePath,
    async () => {
      const claims = await readAllRawClaims(options);
      const normalizedContact = claimantContact.toLowerCase();

      const duplicateClaim = claims.find((existing) => {
        if (existing.foundItemId !== foundItemId) return false;
        if (!ACTIVE_CLAIM_STATUSES.has(existing.status)) return false;

        const sameContact =
          (existing.claimantContact || "").toLowerCase() === normalizedContact;
        const samePair = Boolean(
          lostItemId && existing.lostItemId && existing.lostItemId === lostItemId
        );

        return sameContact || samePair;
      });

      if (duplicateClaim) {
        const err = new Error(
          "An active ownership claim already exists for this item and claimant/match."
        );
        err.status = 409;
        throw err;
      }

      const now = new Date().toISOString();
      const generatedCode = `CLM-${crypto
        .randomBytes(4)
        .toString("hex")
        .toUpperCase()}`;

      const newClaim = {
        id: `claim_${crypto.randomUUID()}`,
        foundItemId,
        lostItemId,
        itemName: foundItem.itemName,
        claimantName,
        claimantContact,
        claimantCode: generatedCode,
        answers,
        clueComparison: evaluateClueComparisonForReviewer(foundItem, answers),
        status: "Pending",
        reviewerNote: "",
        recoveryConfirmed: false,
        recoveredAt: null,
        reviewedAt: null,
        createdAt: now,
        updatedAt: now
      };

      claims.unshift(newClaim);
      await writeAllRawClaims(claims, options);
      return { createdClaim: newClaim, claimantCode: generatedCode };
    }
  );

  if (foundItem.status === "Reported") {
    await updateItemStatus(foundItem.id, "Claim Pending", options);
  }

  return {
    claim: toPublicClaim(createdClaim),
    claimantCode
  };
}

/**
 * Lists public claim summaries without any private clues, answers, contacts, or codes.
 */
async function listPublicClaims(filters = {}, options = {}) {
  const claims = await readAllRawClaims(options);
  const foundItemId = cleanText(filters.foundItemId);
  const statusFilter = cleanText(filters.status);

  return claims
    .filter((claim) => {
      if (foundItemId && claim.foundItemId !== foundItemId) return false;
      if (statusFilter && claim.status !== statusFilter) return false;
      return true;
    })
    .map(toPublicClaim);
}

/**
 * Authorized human-reviewer endpoint data: returns verification answers alongside
 * the Found item's private clues so a human can verify ownership responsibly.
 */
async function inspectClaimForReviewer(claimId, reviewerCode, options = {}) {
  verifyReviewerAuthorization(reviewerCode, options);

  const claims = await readAllRawClaims(options);
  const claim = claims.find((c) => c.id === claimId);
  if (!claim) {
    const err = new Error("Claim not found.");
    err.status = 404;
    throw err;
  }

  const foundItem = await getRawItemById(claim.foundItemId, options);
  const priv = (foundItem && foundItem.private) || {};

  return {
    claim: {
      ...toPublicClaim(claim),
      answers: claim.answers,
      clueComparison: claim.clueComparison,
      claimantContact:
        claim.status === "Approved" ? claim.claimantContact : "(Hidden until Approved)"
    },
    foundItemPrivateClues: {
      exactLocation: priv.exactLocation || "(Not provided)",
      privateDetails: priv.privateDetails || "(Not provided)",
      finderName: priv.reporterName || "(Not provided)",
      finderContact:
        claim.status === "Approved"
          ? priv.reporterContact || "(Not provided)"
          : "(Hidden until Approved)"
    }
  };
}

/**
 * Updates claim status (Pending, Under Review, Approved, Rejected).
 * Requires valid reviewer authorization. Never auto-marks item Recovered.
 */
async function updateClaimStatus(
  claimId,
  { status, reviewerNote, reviewerCode },
  options = {}
) {
  verifyReviewerAuthorization(reviewerCode, options);

  const nextStatus = cleanText(status);
  if (!CLAIM_STATUSES.includes(nextStatus)) {
    const err = new Error(
      `Invalid status "${nextStatus}". Allowed values: ${CLAIM_STATUSES.join(", ")}.`
    );
    err.status = 400;
    throw err;
  }

  const cleanNote = cleanText(reviewerNote);
  if (cleanNote.length > 300) {
    const err = new Error("Reviewer note must be 300 characters or fewer.");
    err.status = 400;
    throw err;
  }

  const filePath = getClaimsFilePath(options.dataDir);
  const { updatedClaim, existingFoundItemId, hasOtherActive } =
    await withFileLock(filePath, async () => {
      const claims = await readAllRawClaims(options);
      const idx = claims.findIndex((c) => c.id === claimId);
      if (idx === -1) {
        const err = new Error("Claim not found.");
        err.status = 404;
        throw err;
      }

      const existing = claims[idx];
      if (existing.recoveryConfirmed) {
        const err = new Error(
          "Cannot change status of a claim that has already been confirmed as Recovered."
        );
        err.status = 409;
        throw err;
      }

      if (nextStatus === "Approved") {
        const otherApproved = claims.some(
          (c, i) =>
            i !== idx &&
            c.foundItemId === existing.foundItemId &&
            c.status === "Approved"
        );
        if (otherApproved) {
          const err = new Error(
            "Another claim is already Approved for this item. Reject or reset it first."
          );
          err.status = 409;
          throw err;
        }
      }

      const now = new Date().toISOString();
      claims[idx] = {
        ...existing,
        status: nextStatus,
        reviewerNote: cleanNote,
        reviewedAt: now,
        updatedAt: now
      };

      await writeAllRawClaims(claims, options);

      const otherActive = claims.some(
        (c, i) =>
          i !== idx &&
          c.foundItemId === existing.foundItemId &&
          ACTIVE_CLAIM_STATUSES.has(c.status)
      );

      return {
        updatedClaim: claims[idx],
        existingFoundItemId: existing.foundItemId,
        hasOtherActive: otherActive
      };
    });

  // Sync Found item status cleanly (still NOT Recovered until recovery confirmation!)
  if (nextStatus === "Approved") {
    await updateItemStatus(
      existingFoundItemId,
      "Verification Approved",
      options
    );
  } else if (nextStatus === "Under Review") {
    await updateItemStatus(existingFoundItemId, "Under Review", options);
  } else if (nextStatus === "Pending") {
    await updateItemStatus(existingFoundItemId, "Claim Pending", options);
  } else if (nextStatus === "Rejected" && !hasOtherActive) {
    await updateItemStatus(existingFoundItemId, "Reported", options);
  }

  return toPublicClaim(updatedClaim);
}

/**
 * Confirms item handoff / recovery ONLY after claim is Approved and authorized
 * by either the Reviewer Code or the Claimant's private claimantCode.
 */
async function confirmRecovery(
  claimId,
  { reviewerCode, claimantCode },
  options = {}
) {
  const suppliedReviewer = cleanText(reviewerCode);
  const suppliedClaimant = cleanText(claimantCode);

  if (!suppliedReviewer && !suppliedClaimant) {
    const err = new Error(
      "Authorization code (reviewerCode or claimantCode) is required to confirm recovery."
    );
    err.status = 401;
    throw err;
  }

  const filePath = getClaimsFilePath(options.dataDir);
  const updatedClaim = await withFileLock(filePath, async () => {
    const claims = await readAllRawClaims(options);
    const idx = claims.findIndex((c) => c.id === claimId);
    if (idx === -1) {
      const err = new Error("Claim not found.");
      err.status = 404;
      throw err;
    }

    const claim = claims[idx];

    let isAuthorized = false;
    if (suppliedReviewer) {
      const expectedReviewer = resolveReviewerCode(options);
      if (expectedReviewer && safeEqualStrings(suppliedReviewer, expectedReviewer)) {
        isAuthorized = true;
      }
    }
    if (!isAuthorized && suppliedClaimant) {
      if (safeEqualStrings(suppliedClaimant, claim.claimantCode)) {
        isAuthorized = true;
      }
    }

    if (!isAuthorized) {
      const err = new Error("Unauthorized: invalid recovery authorization code.");
      err.status = 403;
      throw err;
    }

    if (claim.status !== "Approved") {
      const err = new Error(
        "Recovery can only be confirmed after the claim status is Approved."
      );
      err.status = 400;
      throw err;
    }

    if (claim.recoveryConfirmed) {
      const err = new Error("Recovery has already been confirmed for this claim.");
      err.status = 409;
      throw err;
    }

    const now = new Date().toISOString();
    claims[idx] = {
      ...claim,
      recoveryConfirmed: true,
      recoveredAt: now,
      updatedAt: now
    };

    // Close out any remaining pending/under-review claims on the same recovered item
    for (let i = 0; i < claims.length; i += 1) {
      if (
        i !== idx &&
        claims[i].foundItemId === claim.foundItemId &&
        (claims[i].status === "Pending" || claims[i].status === "Under Review")
      ) {
        claims[i] = {
          ...claims[i],
          status: "Rejected",
          reviewerNote: "Item was recovered by the verified owner.",
          updatedAt: now
        };
      }
    }

    await writeAllRawClaims(claims, options);
    return claims[idx];
  });

  const recoveredItemIds = [];
  const updatedFound = await updateItemStatus(
    updatedClaim.foundItemId,
    "Recovered",
    options
  );
  if (updatedFound) {
    recoveredItemIds.push(updatedFound.id);
  }

  if (updatedClaim.lostItemId) {
    const updatedLost = await updateItemStatus(
      updatedClaim.lostItemId,
      "Recovered",
      options
    );
    if (updatedLost) {
      recoveredItemIds.push(updatedLost.id);
    }
  }

  return {
    claim: toPublicClaim(updatedClaim),
    recoveredItemIds
  };
}

module.exports = {
  CLAIM_STATUSES,
  LOCAL_DEV_REVIEWER_CODE,
  toPublicClaim,
  getVerificationQuestions,
  createClaim,
  listPublicClaims,
  inspectClaimForReviewer,
  updateClaimStatus,
  confirmRecovery
};
