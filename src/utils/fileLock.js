const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");

// In-process queue per file path so concurrent read-modify-write calls
// run sequentially and never overwrite each other's updates.
const fileQueues = new Map();

function withFileLock(filePath, task) {
  const resolved = path.resolve(filePath);
  const previous = fileQueues.get(resolved) || Promise.resolve();

  const next = previous.then(
    () => task(),
    () => task()
  );

  // Store a settled tail so errors do not poison future queued writes
  const cleanup = next.then(
    () => {
      if (fileQueues.get(resolved) === cleanup) {
        fileQueues.delete(resolved);
      }
    },
    () => {
      if (fileQueues.get(resolved) === cleanup) {
        fileQueues.delete(resolved);
      }
    }
  );

  fileQueues.set(resolved, cleanup);
  return next;
}

/**
 * Atomically writes JSON to disk using a unique temp file before renaming.
 */
async function writeJsonAtomic(filePath, data) {
  const dir = path.dirname(filePath);
  await fs.mkdir(dir, { recursive: true });
  const tempPath = `${filePath}.${crypto.randomUUID()}.tmp`;
  await fs.writeFile(tempPath, JSON.stringify(data, null, 2), "utf8");
  await fs.rename(tempPath, filePath);
}

module.exports = {
  withFileLock,
  writeJsonAtomic
};
