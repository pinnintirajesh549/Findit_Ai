const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const env = require("../config/env");

/**
 * Resolves the root local-data directory.
 * Can be overridden with an explicit path (useful for automated tests).
 * Uses the OS temp directory on Vercel because /var/task is read-only.
 */
function resolveDataDir(customDataDir) {
  if (customDataDir) {
    return customDataDir;
  }
  if (process.env.LOCAL_DATA_DIR) {
    return process.env.LOCAL_DATA_DIR;
  }
  if (process.env.VERCEL) {
    return path.join(os.tmpdir(), "findit-local-data");
  }
  return path.join(process.cwd(), "local-data");
}

/**
 * Stores a validated uploaded image buffer.
 * Currently writes to local disk (`local-data/uploads/`), with a clean boundary
 * to swap in Firebase Storage when production mode is enabled later.
 */
async function saveUploadedImage(file, options = {}) {
  if (!file) {
    return null;
  }

  if (env.isProductionMode && env.hasFirebaseConfig) {
    throw new Error(
      "Firebase Storage upload is not yet enabled; run in local mode for Stage 2."
    );
  }

  const dataDir = resolveDataDir(options.dataDir);
  const uploadsDir = path.join(dataDir, "uploads");
  await fs.mkdir(uploadsDir, { recursive: true });

  const ext = file.validatedExt || ".jpg";
  const filename = `${crypto.randomUUID()}${ext}`;
  const destination = path.join(uploadsDir, filename);

  await fs.writeFile(destination, file.buffer);

  return {
    imageUrl: `/uploads/${filename}`,
    filename,
    mimeType: file.validatedMime || file.mimetype,
    size: file.size,
    storageMode: "local-disk"
  };
}

module.exports = {
  resolveDataDir,
  saveUploadedImage
};
