const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { createApp } = require("../src/appFactory");

const REVIEWER_CODE = "STAGE6-REVIEW-KEY";

async function startTestServer(options = {}) {
  const app = createApp({
    reviewerCode: REVIEWER_CODE,
    ...options
  });
  return new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => {
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${server.address().port}`
      });
    });
  });
}

async function submitItem(baseUrl, fields) {
  const form = new FormData();
  Object.entries(fields).forEach(([k, v]) => form.append(k, v));
  const res = await fetch(`${baseUrl}/api/items`, { method: "POST", body: form });
  assert.equal(res.status, 201);
  return (await res.json()).item;
}

test("Prevents conflicting simultaneous Approved claims and supports reviewer-authorized recovery", async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "findit-stage6-"));
  const { server, baseUrl } = await startTestServer({ dataDir });

  try {
    const lostItem = await submitItem(baseUrl, {
      reportType: "lost",
      itemName: "Wireless Headphones",
      category: "electronics",
      description: "Over-ear matte black wireless headphones.",
      date: "2026-12-09",
      approximateLocation: "Student Center"
    });

    const foundItem = await submitItem(baseUrl, {
      reportType: "found",
      itemName: "Black Headphones",
      category: "electronics",
      description: "Found matte black over-ear headphones.",
      date: "2026-12-10",
      approximateLocation: "Student Center Lobby",
      privateDetails: "Small scratch on left earcup"
    });

    // Claim 1
    const c1Res = await fetch(`${baseUrl}/api/claims`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        foundItemId: foundItem.id,
        lostItemId: lostItem.id,
        claimantName: "Owner One",
        claimantContact: "one@example.com",
        answers: { identifyingDetails: "Small scratch on left earcup" }
      })
    });
    assert.equal(c1Res.status, 201);
    const c1 = (await c1Res.json()).claim;

    // Claim 2 (different claimant & no lostItemId)
    const c2Res = await fetch(`${baseUrl}/api/claims`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        foundItemId: foundItem.id,
        claimantName: "Claimant Two",
        claimantContact: "two@example.com",
        answers: { identifyingDetails: "Black headphones in case" }
      })
    });
    assert.equal(c2Res.status, 201);
    const c2 = (await c2Res.json()).claim;

    // Approve Claim 1
    const approve1 = await fetch(`${baseUrl}/api/claims/${c1.id}/status`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        "x-reviewer-code": REVIEWER_CODE
      },
      body: JSON.stringify({ status: "Approved" })
    });
    assert.equal(approve1.status, 200);

    // Attempting to ALSO approve Claim 2 while Claim 1 is Approved must return 409
    const approve2 = await fetch(`${baseUrl}/api/claims/${c2.id}/status`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        "x-reviewer-code": REVIEWER_CODE
      },
      body: JSON.stringify({ status: "Approved" })
    });
    assert.equal(approve2.status, 409);

    // Confirm recovery using reviewerCode (auto-rejects Claim 2 and marks both items Recovered)
    const recoverRes = await fetch(`${baseUrl}/api/claims/${c1.id}/recover`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-reviewer-code": REVIEWER_CODE
      },
      body: JSON.stringify({})
    });
    assert.equal(recoverRes.status, 200);

    // Claim 2 should now be auto-closed as Rejected
    const claimsList = await (await fetch(`${baseUrl}/api/claims`)).json();
    const updatedC2 = claimsList.claims.find((c) => c.id === c2.id);
    assert.equal(updatedC2.status, "Rejected");

    // Re-confirming recovery is blocked (409)
    const doubleRecover = await fetch(`${baseUrl}/api/claims/${c1.id}/recover`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-reviewer-code": REVIEWER_CODE
      },
      body: JSON.stringify({})
    });
    assert.equal(doubleRecover.status, 409);

    // Linking an already-Recovered Lost item to a new Found item is blocked (409)
    const found2 = await submitItem(baseUrl, {
      reportType: "found",
      itemName: "Other Headphones",
      category: "electronics",
      description: "Another pair of black headphones.",
      date: "2026-12-10",
      approximateLocation: "Library"
    });
    const linkRecoveredLost = await fetch(`${baseUrl}/api/claims`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        foundItemId: found2.id,
        lostItemId: lostItem.id,
        claimantName: "Owner One",
        claimantContact: "one@example.com",
        answers: { identifyingDetails: "Trying to link recovered lost item" }
      })
    });
    assert.equal(linkRecoveredLost.status, 409);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test("Rate limiter blocks repeated unauthorized reviewer attempts with 429", async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "findit-stage6-"));
  const { server, baseUrl } = await startTestServer({
    dataDir,
    authRateLimit: { windowMs: 60000, maxRequests: 3 }
  });

  try {
    const foundItem = await submitItem(baseUrl, {
      reportType: "found",
      itemName: "Calculator",
      category: "electronics",
      description: "Graphing calculator in black cover.",
      date: "2026-12-10",
      approximateLocation: "Math Building"
    });

    const claim = (
      await (
        await fetch(`${baseUrl}/api/claims`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            foundItemId: foundItem.id,
            claimantName: "Taylor",
            claimantContact: "taylor@example.com",
            answers: { identifyingDetails: "Name sticker inside cover" }
          })
        })
      ).json()
    ).claim;

    for (let i = 0; i < 3; i += 1) {
      const res = await fetch(`${baseUrl}/api/claims/${claim.id}/inspect`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-reviewer-code": "BAD-GUESS"
        },
        body: JSON.stringify({})
      });
      assert.equal(res.status, 403);
    }

    const throttled = await fetch(`${baseUrl}/api/claims/${claim.id}/inspect`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-reviewer-code": "BAD-GUESS"
      },
      body: JSON.stringify({})
    });
    assert.equal(throttled.status, 429);
    assert.ok(throttled.headers.get("retry-after"));
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test("Security headers, query safety, malformed JSON handling, and concurrent writes work reliably", async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "findit-stage6-"));
  const { server, baseUrl } = await startTestServer({ dataDir });

  try {
    // 1. Security headers
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.headers.get("x-powered-by"), null);
    assert.equal(healthRes.headers.get("x-content-type-options"), "nosniff");
    assert.equal(healthRes.headers.get("x-frame-options"), "DENY");
    assert.match(
      healthRes.headers.get("content-security-policy") || "",
      /default-src 'self'/
    );

    // 2. Query array injection does not crash
    const arrayQueryRes = await fetch(
      `${baseUrl}/api/items?type=lost&type=found&category=bags`
    );
    assert.equal(arrayQueryRes.status, 200);

    // 3. Invalid ID format returns 400
    const badIdRes = await fetch(`${baseUrl}/api/items/invalid$id!`);
    assert.equal(badIdRes.status, 400);

    // 4. Malformed JSON returns clean 400
    const badJsonRes = await fetch(`${baseUrl}/api/claims`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{bad-json"
    });
    assert.equal(badJsonRes.status, 400);
    const badJsonBody = await badJsonRes.json();
    assert.match(badJsonBody.error, /Invalid JSON/i);

    // 5. Concurrent writes preserve all 5 items without race-condition loss
    const requests = Array.from({ length: 5 }, (_, idx) =>
      submitItem(baseUrl, {
        reportType: idx % 2 === 0 ? "lost" : "found",
        itemName: `Concurrent Item ${idx + 1}`,
        category: "other",
        description: `Testing concurrent persistence safely #${idx + 1}.`,
        date: "2026-12-10",
        approximateLocation: "Main Quad"
      })
    );
    await Promise.all(requests);

    const allItems = await (await fetch(`${baseUrl}/api/items`)).json();
    assert.equal(allItems.count, 5);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test("Cloud Run deployment preparation files exist and are properly configured", async () => {
  const rootDir = path.join(__dirname, "..");
  const dockerfile = await fs.readFile(path.join(rootDir, "Dockerfile"), "utf8");
  const dockerignore = await fs.readFile(
    path.join(rootDir, ".dockerignore"),
    "utf8"
  );
  const readme = await fs.readFile(path.join(rootDir, "README.md"), "utf8");
  const serverCode = await fs.readFile(
    path.join(rootDir, "src", "server.js"),
    "utf8"
  );

  assert.match(dockerfile, /EXPOSE 8080/);
  assert.match(dockerfile, /USER node/);
  assert.match(dockerfile, /npm ci --omit=dev/);
  assert.match(dockerignore, /local-data/);
  assert.match(dockerignore, /\.env/);
  assert.match(readme, /Google Cloud Run/i);
  assert.match(readme, /REVIEWER_CODE/);
  assert.match(serverCode, /SIGTERM/);
});

test("resolveDataDir uses OS temp directory when running on Vercel", () => {
  const { resolveDataDir } = require("../src/services/storageService");
  const prevVercel = process.env.VERCEL;
  const prevLocalDir = process.env.LOCAL_DATA_DIR;
  delete process.env.LOCAL_DATA_DIR;
  process.env.VERCEL = "1";

  try {
    const resolved = resolveDataDir();
    assert.equal(resolved, path.join(os.tmpdir(), "findit-local-data"));
  } finally {
    if (prevVercel === undefined) {
      delete process.env.VERCEL;
    } else {
      process.env.VERCEL = prevVercel;
    }
    if (prevLocalDir !== undefined) {
      process.env.LOCAL_DATA_DIR = prevLocalDir;
    }
  }
});
