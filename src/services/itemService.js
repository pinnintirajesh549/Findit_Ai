const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const env = require("../config/env");
const { resolveDataDir } = require("./storageService");
const { withFileLock, writeJsonAtomic } = require("../utils/fileLock");

/**
 * Strips private fields (exact location, hidden identifying details, reporter contact)
 * before returning an item to any public API consumer.
 */
function toPublicItem(record) {
  if (!record) {
    return null;
  }

  const priv = record.private || {};

  return {
    id: record.id,
    reportType: record.reportType,
    itemName: record.itemName,
    category: record.category,
    description: record.description,
    date: record.date,
    approximateLocation: record.approximateLocation,
    imageUrl: record.imageUrl || null,
    status: record.status,
    createdAt: record.createdAt,
    hasPrivateClues: Boolean(priv.exactLocation || priv.privateDetails)
  };
}

function getItemsFilePath(dataDir) {
  return path.join(resolveDataDir(dataDir), "items.json");
}

async function readAllRawItems(options = {}) {
  if (env.isProductionMode && env.hasFirebaseConfig) {
    throw new Error(
      "Firestore persistence is not yet enabled; run in local mode for Stage 2."
    );
  }

  const filePath = getItemsFilePath(options.dataDir);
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

async function writeAllRawItems(items, options = {}) {
  const filePath = getItemsFilePath(options.dataDir);
  await writeJsonAtomic(filePath, items);
}

/**
 * Creates and persists a new Lost or Found item report.
 * Stores public fields at the top level and private fields inside `private`.
 */
async function createItem({ publicFields, privateFields, imageMeta }, options = {}) {
  const filePath = getItemsFilePath(options.dataDir);

  return withFileLock(filePath, async () => {
    const items = await readAllRawItems(options);

    const newRecord = {
      id: `item_${crypto.randomUUID()}`,
      reportType: publicFields.reportType,
      itemName: publicFields.itemName,
      category: publicFields.category,
      description: publicFields.description,
      date: publicFields.date,
      approximateLocation: publicFields.approximateLocation,
      imageUrl: imageMeta ? imageMeta.imageUrl : null,
      imageMeta: imageMeta
        ? {
            filename: imageMeta.filename,
            mimeType: imageMeta.mimeType,
            size: imageMeta.size,
            storageMode: imageMeta.storageMode
          }
        : null,
      status: "Reported",
      createdAt: new Date().toISOString(),
      private: {
        exactLocation: privateFields.exactLocation || "",
        privateDetails: privateFields.privateDetails || "",
        reporterName: privateFields.reporterName || "",
        reporterContact: privateFields.reporterContact || ""
      }
    };

    items.unshift(newRecord);
    await writeAllRawItems(items, options);

    return toPublicItem(newRecord);
  });
}

/**
 * Lists public item reports, optionally filtered by type or category.
 * Always removes private information before returning.
 */
async function listPublicItems(filters = {}, options = {}) {
  const items = await readAllRawItems(options);

  const typeFilter =
    typeof filters.type === "string" ? filters.type.trim().toLowerCase() : "";
  const categoryFilter =
    typeof filters.category === "string"
      ? filters.category.trim().toLowerCase()
      : "";

  return items
    .filter((item) => {
      if (typeFilter && item.reportType !== typeFilter) {
        return false;
      }
      if (categoryFilter && item.category !== categoryFilter) {
        return false;
      }
      return true;
    })
    .map(toPublicItem);
}

/**
 * Retrieves a single item by ID, returning ONLY public fields.
 */
async function getPublicItemById(id, options = {}) {
  const items = await readAllRawItems(options);
  const match = items.find((item) => item.id === id);
  return toPublicItem(match);
}

/**
 * Internal server-only lookup that includes private clues for verification
 * and claim review. NEVER expose this directly through public API routes.
 */
async function getRawItemById(id, options = {}) {
  const items = await readAllRawItems(options);
  return items.find((item) => item.id === id) || null;
}

/**
 * Updates an item's workflow status (e.g. Reported, Claim Pending,
 * Verification Approved, Recovered) and returns the public representation.
 */
async function updateItemStatus(id, nextStatus, options = {}) {
  const filePath = getItemsFilePath(options.dataDir);

  return withFileLock(filePath, async () => {
    const items = await readAllRawItems(options);
    const index = items.findIndex((item) => item.id === id);
    if (index === -1) {
      return null;
    }

    items[index] = {
      ...items[index],
      status: nextStatus,
      updatedAt: new Date().toISOString()
    };

    await writeAllRawItems(items, options);
    return toPublicItem(items[index]);
  });
}

module.exports = {
  toPublicItem,
  createItem,
  listPublicItems,
  getPublicItemById,
  getRawItemById,
  updateItemStatus
};
