const env = require("../config/env");
const { listPublicItems } = require("./itemService");

const DEFAULT_GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";
const DEFAULT_MIN_SCORE = 40;
const MATCH_LABEL = "Possible Match (Needs Verification)";

const CATEGORY_LABELS = {
  electronics: "Electronics",
  "wallet-keys": "Wallets & Keys",
  bags: "Bags & Backpacks",
  "documents-ids": "Documents & IDs",
  clothing: "Clothing",
  accessories: "Watches, Glasses & Accessories",
  other: "Other"
};

const STOP_WORDS = new Set([
  "a",
  "an",
  "the",
  "and",
  "or",
  "but",
  "in",
  "on",
  "at",
  "to",
  "for",
  "of",
  "with",
  "by",
  "from",
  "is",
  "was",
  "are",
  "my",
  "it",
  "this",
  "that",
  "near",
  "around",
  "inside",
  "lost",
  "found",
  "item"
]);

/**
 * Picks ONLY public fields so private clues, exact locations, and reporter contacts
 * are never used in matching or sent to Gemini.
 */
function sanitizePublicItem(item) {
  if (!item) return null;
  return {
    id: item.id,
    reportType: item.reportType,
    itemName: item.itemName,
    category: item.category,
    description: item.description,
    date: item.date,
    approximateLocation: item.approximateLocation,
    imageUrl: item.imageUrl || null,
    status: item.status || "Reported",
    createdAt: item.createdAt,
    hasPrivateClues: Boolean(item.hasPrivateClues)
  };
}

function tokenize(text) {
  if (typeof text !== "string") return [];
  const cleaned = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((word) => word.length >= 2 && !STOP_WORDS.has(word));
  return Array.from(new Set(cleaned));
}

function findMatchingTokens(tokensA, tokensB) {
  const exactMatches = [];
  const partialMatches = [];
  let weightedOverlap = 0;

  for (const a of tokensA) {
    if (tokensB.includes(a)) {
      exactMatches.push(a);
      weightedOverlap += 1;
      continue;
    }

    const partial = tokensB.find(
      (b) =>
        a.length >= 4 &&
        b.length >= 4 &&
        (a.includes(b) || b.includes(a))
    );
    if (partial) {
      partialMatches.push(`${a}/${partial}`);
      weightedOverlap += 0.85;
    }
  }

  return { exactMatches, partialMatches, weightedOverlap };
}

function computeTokenSimilarity(tokensA, tokensB) {
  if (tokensA.length === 0 || tokensB.length === 0) {
    return { similarity: 0, exactMatches: [], partialMatches: [] };
  }

  const { exactMatches, partialMatches, weightedOverlap } = findMatchingTokens(
    tokensA,
    tokensB
  );

  if (weightedOverlap === 0) {
    return { similarity: 0, exactMatches: [], partialMatches: [] };
  }

  const minLen = Math.min(tokensA.length, tokensB.length);
  const unionLen = tokensA.length + tokensB.length - Math.min(weightedOverlap, minLen);
  const overlapCoeff = Math.min(1, weightedOverlap / minLen);
  const jaccard = unionLen > 0 ? Math.min(1, weightedOverlap / unionLen) : 0;

  const similarity = 0.65 * overlapCoeff + 0.35 * jaccard;
  return { similarity, exactMatches, partialMatches };
}

function daysBetweenDates(dateA, dateB) {
  const msA = Date.parse(`${dateA}T00:00:00Z`);
  const msB = Date.parse(`${dateB}T00:00:00Z`);
  if (Number.isNaN(msA) || Number.isNaN(msB)) return null;
  return Math.round(Math.abs(msA - msB) / (1000 * 60 * 60 * 24));
}

/**
 * Computes a deterministic 0–100 rule-based score and plain-English reasons
 * comparing ONE Lost item and ONE Found item using public fields only.
 */
function scoreLostAndFoundPair(lostItem, foundItem) {
  const reasons = [];
  let score = 0;

  // 1. Category comparison (25 pts max)
  if (lostItem.category && lostItem.category === foundItem.category) {
    if (lostItem.category === "other") {
      score += 10;
      reasons.push("Both items are listed under the Other category.");
    } else {
      score += 25;
      const label = CATEGORY_LABELS[lostItem.category] || lostItem.category;
      reasons.push(`Both items are in the ${label} category.`);
    }
  }

  // 2. Item name similarity (30 pts max)
  const normLostName = (lostItem.itemName || "").trim().toLowerCase();
  const normFoundName = (foundItem.itemName || "").trim().toLowerCase();
  const lostNameTokens = tokenize(lostItem.itemName);
  const foundNameTokens = tokenize(foundItem.itemName);

  if (normLostName && normLostName === normFoundName) {
    score += 30;
    reasons.push(`Exact matching item name ("${lostItem.itemName}").`);
  } else {
    const nameMatch = computeTokenSimilarity(lostNameTokens, foundNameTokens);
    const namePoints = Math.round(nameMatch.similarity * 30);
    if (namePoints > 0) {
      score += namePoints;
      const matched = [...nameMatch.exactMatches, ...nameMatch.partialMatches];
      reasons.push(`Similar item names (${matched.join(", ")}).`);
    }
  }

  // 3. Description & cross-text keyword similarity (25 pts max)
  const lostTextTokens = tokenize(`${lostItem.itemName} ${lostItem.description}`);
  const foundTextTokens = tokenize(`${foundItem.itemName} ${foundItem.description}`);
  const descMatch = computeTokenSimilarity(lostTextTokens, foundTextTokens);
  const descPoints = Math.round(descMatch.similarity * 25);
  if (descPoints > 0) {
    score += descPoints;
    const keywords = descMatch.exactMatches.slice(0, 5);
    if (keywords.length > 0) {
      reasons.push(`Shared description keywords: ${keywords.join(", ")}.`);
    } else if (descMatch.partialMatches.length > 0) {
      reasons.push(
        `Related description terms: ${descMatch.partialMatches.slice(0, 4).join(", ")}.`
      );
    }
  }

  // 4. Approximate location similarity (10 pts max)
  const lostLocTokens = tokenize(lostItem.approximateLocation);
  const foundLocTokens = tokenize(foundItem.approximateLocation);
  const locMatch = computeTokenSimilarity(lostLocTokens, foundLocTokens);
  const locPoints = Math.round(locMatch.similarity * 10);
  if (locPoints > 0) {
    score += locPoints;
    const locTerms = [...locMatch.exactMatches, ...locMatch.partialMatches];
    reasons.push(`Similar approximate location (${locTerms.join(", ")}).`);
  }

  // 5. Date proximity (10 pts max)
  const daysApart = daysBetweenDates(lostItem.date, foundItem.date);
  if (daysApart !== null) {
    if (daysApart === 0) {
      score += 10;
      reasons.push(`Reported on the same date (${lostItem.date}).`);
    } else if (daysApart <= 2) {
      score += 8;
      reasons.push(
        `Reported within ${daysApart} day${daysApart === 1 ? "" : "s"} of each other.`
      );
    } else if (daysApart <= 7) {
      score += 5;
      reasons.push(`Reported within ${daysApart} days of each other.`);
    } else if (daysApart <= 14) {
      score += 2;
      reasons.push(`Reported within 2 weeks (${daysApart} days apart).`);
    }
  }

  const boundedScore = Math.max(0, Math.min(100, Math.round(score)));

  return {
    lostItem: sanitizePublicItem(lostItem),
    foundItem: sanitizePublicItem(foundItem),
    score: boundedScore,
    matchLabel: MATCH_LABEL,
    reasons,
    engine: "rule-based"
  };
}

/**
 * Runs deterministic rule-based matching ONLY between Lost and Found items.
 * Never matches Lost-to-Lost or Found-to-Found.
 */
function runRuleBasedMatching(items, options = {}) {
  const minScore =
    typeof options.minScore === "number" ? options.minScore : DEFAULT_MIN_SCORE;
  const focusItemId = options.itemId || null;

  const publicItems = items.map(sanitizePublicItem);
  const lostItems = publicItems.filter((item) => item.reportType === "lost");
  const foundItems = publicItems.filter((item) => item.reportType === "found");

  const candidates = [];

  for (const lost of lostItems) {
    for (const found of foundItems) {
      if (focusItemId && lost.id !== focusItemId && found.id !== focusItemId) {
        continue;
      }

      const scored = scoreLostAndFoundPair(lost, found);
      if (scored.score >= minScore && scored.reasons.length > 0) {
        candidates.push(scored);
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates;
}

function buildGeminiPrompt(lostItems, foundItems, minScore) {
  const safeLost = lostItems.map((item) => ({
    id: item.id,
    itemName: item.itemName,
    category: item.category,
    description: item.description,
    date: item.date,
    approximateLocation: item.approximateLocation
  }));

  const safeFound = foundItems.map((item) => ({
    id: item.id,
    itemName: item.itemName,
    category: item.category,
    description: item.description,
    date: item.date,
    approximateLocation: item.approximateLocation
  }));

  return [
    "You are FindIt AI, an assistant that identifies POSSIBLE matches between Lost item reports and Found item reports.",
    "Rules:",
    "1. Only compare LOST items with FOUND items. Never pair Lost with Lost or Found with Found.",
    "2. Never declare ownership confirmed. Matches are only possibilities requiring human verification.",
    `3. Return only pairs with score >= ${minScore} (0 to 100).`,
    "4. Provide 2-4 concise, factual reasons referencing only the provided public fields.",
    '5. Respond strictly as JSON matching: {"matches":[{"lostId":"...","foundId":"...","score":75,"reasons":["..."]}]}',
    "",
    `LOST ITEMS: ${JSON.stringify(safeLost)}`,
    `FOUND ITEMS: ${JSON.stringify(safeFound)}`
  ].join("\n");
}

async function createDefaultGeminiClient(apiKey) {
  const { GoogleGenAI } = await import("@google/genai");
  return new GoogleGenAI({ apiKey });
}

function parseGeminiJson(rawText) {
  if (!rawText || typeof rawText !== "string") {
    throw new Error("Empty response from Gemini.");
  }

  const trimmed = rawText.trim();
  const withoutFences = trimmed
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/, "");

  const parsed = JSON.parse(withoutFences);
  if (!parsed || !Array.isArray(parsed.matches)) {
    throw new Error("Gemini JSON response did not include a matches array.");
  }
  return parsed.matches;
}

async function runGeminiMatching(lostItems, foundItems, options = {}) {
  const apiKey =
    options.apiKey !== undefined ? options.apiKey : env.geminiApiKey;

  if (!apiKey || !apiKey.trim()) {
    return { status: "not-configured", matches: null };
  }

  const minScore =
    typeof options.minScore === "number" ? options.minScore : DEFAULT_MIN_SCORE;
  const focusItemId = options.itemId || null;

  const lostMap = new Map(lostItems.map((item) => [item.id, item]));
  const foundMap = new Map(foundItems.map((item) => [item.id, item]));

  const client =
    options.geminiClient || (await createDefaultGeminiClient(apiKey.trim()));
  const modelName = options.model || DEFAULT_GEMINI_MODEL;

  const prompt = buildGeminiPrompt(lostItems, foundItems, minScore);
  const response = await client.models.generateContent({
    model: modelName,
    contents: prompt,
    config: {
      responseMimeType: "application/json",
      temperature: 0.2
    }
  });

  const rawMatches = parseGeminiJson(response && response.text);
  const validatedMatches = [];
  const seenPairs = new Set();

  for (const entry of rawMatches) {
    if (!entry || typeof entry !== "object") continue;

    const lostItem = lostMap.get(entry.lostId);
    const foundItem = foundMap.get(entry.foundId);

    // Strictly enforce Lost-to-Found only and ignore unknown IDs
    if (!lostItem || !foundItem) continue;
    if (focusItemId && lostItem.id !== focusItemId && foundItem.id !== focusItemId) {
      continue;
    }

    const pairKey = `${lostItem.id}::${foundItem.id}`;
    if (seenPairs.has(pairKey)) continue;
    seenPairs.add(pairKey);

    const numericScore = Number(entry.score);
    if (Number.isNaN(numericScore)) continue;
    const score = Math.max(0, Math.min(100, Math.round(numericScore)));
    if (score < minScore) continue;

    const reasons = Array.isArray(entry.reasons)
      ? entry.reasons
          .filter((r) => typeof r === "string" && r.trim().length > 0)
          .map((r) => r.trim())
          .slice(0, 5)
      : [];

    if (reasons.length === 0) {
      reasons.push("Gemini detected similarities between the public item details.");
    }

    validatedMatches.push({
      lostItem: sanitizePublicItem(lostItem),
      foundItem: sanitizePublicItem(foundItem),
      score,
      matchLabel: MATCH_LABEL,
      reasons,
      engine: "gemini"
    });
  }

  validatedMatches.sort((a, b) => b.score - a.score);

  return {
    status: "connected",
    model: modelName,
    matches: validatedMatches
  };
}

/**
 * Finds possible Lost-to-Found matches using Google Gemini when configured,
 * and falls back cleanly to rule-based matching when unconfigured or unavailable.
 */
async function findMatches(options = {}) {
  const minScore =
    typeof options.minScore === "number" ? options.minScore : DEFAULT_MIN_SCORE;
  const focusItemId = options.itemId || null;

  const publicItems = Array.isArray(options.items)
    ? options.items.map(sanitizePublicItem)
    : await listPublicItems({}, { dataDir: options.dataDir });

  if (focusItemId) {
    const targetExists = publicItems.some((item) => item.id === focusItemId);
    if (!targetExists) {
      const notFoundErr = new Error("Item report not found.");
      notFoundErr.status = 404;
      throw notFoundErr;
    }
  }

  const lostItems = publicItems.filter((item) => item.reportType === "lost");
  const foundItems = publicItems.filter((item) => item.reportType === "found");

  const apiKey =
    options.apiKey !== undefined ? options.apiKey : env.geminiApiKey;
  const hasKey = Boolean(apiKey && apiKey.trim().length > 0);

  // If there aren't both lost and found items yet, no pairs can exist
  if (lostItems.length === 0 || foundItems.length === 0) {
    return {
      engine: hasKey ? "gemini-ready" : "rule-based",
      geminiStatus: hasKey ? "configured" : "not-configured",
      fallbackUsed: false,
      notice: hasKey
        ? "Add at least one Lost item and one Found item to compare pairs."
        : "Gemini API key is not configured. Using local rule-based matching.",
      totalLost: lostItems.length,
      totalFound: foundItems.length,
      count: 0,
      matches: []
    };
  }

  if (!hasKey) {
    const matches = runRuleBasedMatching(publicItems, {
      minScore,
      itemId: focusItemId
    });
    return {
      engine: "rule-based",
      geminiStatus: "not-configured",
      fallbackUsed: false,
      notice:
        "Gemini API key is not configured. Showing local rule-based matching results.",
      totalLost: lostItems.length,
      totalFound: foundItems.length,
      count: matches.length,
      matches
    };
  }

  try {
    const geminiResult = await runGeminiMatching(lostItems, foundItems, {
      ...options,
      minScore,
      itemId: focusItemId
    });

    return {
      engine: "gemini",
      model: geminiResult.model,
      geminiStatus: "connected",
      fallbackUsed: false,
      notice: `Matched using Google Gemini (${geminiResult.model}). Human verification is still required.`,
      totalLost: lostItems.length,
      totalFound: foundItems.length,
      count: geminiResult.matches.length,
      matches: geminiResult.matches
    };
  } catch (err) {
    // Never log API keys or secrets on fallback
    console.warn("Gemini matching unavailable, falling back to rule-based:", err.message);
    const fallbackMatches = runRuleBasedMatching(publicItems, {
      minScore,
      itemId: focusItemId
    }).map((match) => ({
      ...match,
      engine: "rule-based-fallback"
    }));

    return {
      engine: "rule-based-fallback",
      geminiStatus: "unavailable",
      fallbackUsed: true,
      notice:
        "Google Gemini was unavailable, so local rule-based matching was used instead.",
      totalLost: lostItems.length,
      totalFound: foundItems.length,
      count: fallbackMatches.length,
      matches: fallbackMatches
    };
  }
}

module.exports = {
  DEFAULT_GEMINI_MODEL,
  DEFAULT_MIN_SCORE,
  MATCH_LABEL,
  sanitizePublicItem,
  scoreLostAndFoundPair,
  runRuleBasedMatching,
  findMatches
};
