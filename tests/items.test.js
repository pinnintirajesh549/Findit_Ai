const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { createApp } = require("../src/appFactory");

// Minimal valid 1x1 PNG header + bytes for testing real magic-byte validation
function createValidPngBuffer() {
  return Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
    0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53,
    0xde
  ]);
}

async function startTestServer(dataDir) {
  const app = createApp({ dataDir });
  return new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => {
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${server.address().port}`
      });
    });
  });
}

test("GET /report.html serves the Report Item page", async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "findit-stage2-"));
  const { server, baseUrl } = await startTestServer(dataDir);

  try {
    const res = await fetch(`${baseUrl}/report.html`);
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /Report a Lost or Found Item/);
    assert.match(html, /Approximate Location/);
    assert.match(html, /Ownership &amp; Safety Details/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test("POST /api/items saves report with image, persists across restart, and hides private fields", async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "findit-stage2-"));
  let serverInfo = await startTestServer(dataDir);
  let createdId = null;
  let uploadedImageUrl = null;

  try {
    const form = new FormData();
    form.append("reportType", "found");
    form.append("itemName", "Blue Backpack");
    form.append("category", "bags");
    form.append("description", "Navy blue canvas backpack with two front pockets.");
    form.append("date", "2026-12-08");
    form.append("approximateLocation", "Central Library Entrance");
    form.append("exactLocation", "Behind stone bench #3 on the north side");
    form.append("privateDetails", "Contains a red math notebook and silver flash drive");
    form.append("reporterName", "Sam");
    form.append("reporterContact", "sam@example.com");
    form.append(
      "image",
      new Blob([createValidPngBuffer()], { type: "image/png" }),
      "backpack.png"
    );

    const postRes = await fetch(`${serverInfo.baseUrl}/api/items`, {
      method: "POST",
      body: form
    });

    assert.equal(postRes.status, 201);
    const postBody = await postRes.json();
    assert.equal(postBody.item.itemName, "Blue Backpack");
    assert.equal(postBody.item.reportType, "found");
    assert.equal(postBody.item.hasPrivateClues, true);
    assert.match(postBody.item.imageUrl, /^\/uploads\/.*\.png$/);

    // Privacy check on POST response
    const postText = JSON.stringify(postBody);
    assert.equal(postBody.item.private, undefined);
    assert.equal(postBody.item.exactLocation, undefined);
    assert.equal(postBody.item.privateDetails, undefined);
    assert.equal(postText.includes("stone bench #3"), false);
    assert.equal(postText.includes("red math notebook"), false);
    assert.equal(postText.includes("sam@example.com"), false);

    createdId = postBody.item.id;
    uploadedImageUrl = postBody.item.imageUrl;

    // Verify uploaded image can be fetched
    const imgRes = await fetch(`${serverInfo.baseUrl}${uploadedImageUrl}`);
    assert.equal(imgRes.status, 200);
  } finally {
    await new Promise((resolve) => serverInfo.server.close(resolve));
  }

  // Simulate server restart by creating a brand-new Express app instance using the same dataDir
  serverInfo = await startTestServer(dataDir);
  try {
    const listRes = await fetch(`${serverInfo.baseUrl}/api/items`);
    assert.equal(listRes.status, 200);
    const listBody = await listRes.json();
    assert.equal(listBody.count, 1);
    assert.equal(listBody.items[0].id, createdId);

    const listText = JSON.stringify(listBody);
    assert.equal(listText.includes("stone bench #3"), false);
    assert.equal(listText.includes("red math notebook"), false);
    assert.equal(listText.includes("sam@example.com"), false);

    const singleRes = await fetch(`${serverInfo.baseUrl}/api/items/${createdId}`);
    assert.equal(singleRes.status, 200);
    const singleBody = await singleRes.json();
    assert.equal(singleBody.item.itemName, "Blue Backpack");
    assert.equal(singleBody.item.private, undefined);

    // Verify private fields WERE safely persisted on disk for server-side verification later
    const rawSaved = JSON.parse(
      await fs.readFile(path.join(dataDir, "items.json"), "utf8")
    );
    assert.equal(
      rawSaved[0].private.exactLocation,
      "Behind stone bench #3 on the north side"
    );
    assert.equal(
      rawSaved[0].private.privateDetails,
      "Contains a red math notebook and silver flash drive"
    );
  } finally {
    await new Promise((resolve) => serverInfo.server.close(resolve));
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test("POST /api/items rejects invalid image MIME types, spoofed images, and >5MB files", async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "findit-stage2-"));
  const { server, baseUrl } = await startTestServer(dataDir);

  try {
    // 1. Disallowed MIME type
    const textForm = new FormData();
    textForm.append("reportType", "lost");
    textForm.append("itemName", "Phone");
    textForm.append("category", "electronics");
    textForm.append("description", "Black smartphone in a clear case.");
    textForm.append("date", "2026-12-08");
    textForm.append("approximateLocation", "Train Station");
    textForm.append(
      "image",
      new Blob(["not an image"], { type: "text/plain" }),
      "notes.txt"
    );

    const badMimeRes = await fetch(`${baseUrl}/api/items`, {
      method: "POST",
      body: textForm
    });
    assert.equal(badMimeRes.status, 400);

    // 2. Spoofed file claiming image/jpeg with plain text bytes
    const spoofForm = new FormData();
    spoofForm.append("reportType", "lost");
    spoofForm.append("itemName", "Phone");
    spoofForm.append("category", "electronics");
    spoofForm.append("description", "Black smartphone in a clear case.");
    spoofForm.append("date", "2026-12-08");
    spoofForm.append("approximateLocation", "Train Station");
    spoofForm.append(
      "image",
      new Blob(["fake jpeg contents"], { type: "image/jpeg" }),
      "fake.jpg"
    );

    const spoofRes = await fetch(`${baseUrl}/api/items`, {
      method: "POST",
      body: spoofForm
    });
    assert.equal(spoofRes.status, 400);

    // 3. Oversized (> 5 MB) file
    const bigBuffer = Buffer.alloc(5 * 1024 * 1024 + 100, 0);
    bigBuffer[0] = 0xff;
    bigBuffer[1] = 0xd8;
    bigBuffer[2] = 0xff;

    const bigForm = new FormData();
    bigForm.append("reportType", "lost");
    bigForm.append("itemName", "Phone");
    bigForm.append("category", "electronics");
    bigForm.append("description", "Black smartphone in a clear case.");
    bigForm.append("date", "2026-12-08");
    bigForm.append("approximateLocation", "Train Station");
    bigForm.append(
      "image",
      new Blob([bigBuffer], { type: "image/jpeg" }),
      "huge.jpg"
    );

    const bigRes = await fetch(`${baseUrl}/api/items`, {
      method: "POST",
      body: bigForm
    });
    assert.equal(bigRes.status, 400);
    const bigBody = await bigRes.json();
    assert.match(bigBody.error, /5 MB/i);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test("POST /api/items returns field errors for missing fields and GET missing ID returns 404", async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "findit-stage2-"));
  const { server, baseUrl } = await startTestServer(dataDir);

  try {
    const emptyForm = new FormData();
    emptyForm.append("reportType", "lost");

    const badRes = await fetch(`${baseUrl}/api/items`, {
      method: "POST",
      body: emptyForm
    });
    assert.equal(badRes.status, 400);
    const badBody = await badRes.json();
    assert.ok(badBody.errors.itemName);
    assert.ok(badBody.errors.category);
    assert.ok(badBody.errors.description);
    assert.ok(badBody.errors.date);
    assert.ok(badBody.errors.approximateLocation);

    const missingRes = await fetch(`${baseUrl}/api/items/item_does_not_exist`);
    assert.equal(missingRes.status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});
