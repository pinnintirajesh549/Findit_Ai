const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { createApp } = require("../src/appFactory");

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

test("GET /dashboard.html and dashboard assets load cleanly", async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "findit-stage3-"));
  const { server, baseUrl } = await startTestServer(dataDir);

  try {
    const htmlRes = await fetch(`${baseUrl}/dashboard.html`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.match(html, /Lost &amp; Found Dashboard/);
    assert.match(html, /id="stat-total"/);
    assert.match(html, /id="stat-lost"/);
    assert.match(html, /id="stat-found"/);
    assert.match(html, /id="search-input"/);
    assert.match(html, /id="category-filter"/);
    assert.match(html, /id="item-modal"/);

    const cssRes = await fetch(`${baseUrl}/css/dashboard.css`);
    assert.equal(cssRes.status, 200);

    const jsRes = await fetch(`${baseUrl}/js/dashboard.js`);
    assert.equal(jsRes.status, 200);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test("Dashboard API endpoints support Lost/Found/category filtering and protect private fields", async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "findit-stage3-"));
  const { server, baseUrl } = await startTestServer(dataDir);

  try {
    const lostForm = new FormData();
    lostForm.append("reportType", "lost");
    lostForm.append("itemName", "Silver Laptop");
    lostForm.append("category", "electronics");
    lostForm.append("description", "13-inch silver laptop in a grey sleeve.");
    lostForm.append("date", "2026-12-08");
    lostForm.append("approximateLocation", "Engineering Hall");
    lostForm.append("exactLocation", "Room 302 back desk");
    lostForm.append("privateDetails", "Serial SN-998877");
    lostForm.append("reporterContact", "owner@example.com");

    const foundForm = new FormData();
    foundForm.append("reportType", "found");
    foundForm.append("itemName", "Green Water Bottle");
    foundForm.append("category", "other");
    foundForm.append("description", "Insulated green bottle with metal cap.");
    foundForm.append("date", "2026-12-09");
    foundForm.append("approximateLocation", "Campus Gym");
    foundForm.append("exactLocation", "Locker row B shelf 2");
    foundForm.append("privateDetails", "Initials JR scratched on bottom");
    foundForm.append("reporterContact", "finder@example.com");

    const res1 = await fetch(`${baseUrl}/api/items`, { method: "POST", body: lostForm });
    const res2 = await fetch(`${baseUrl}/api/items`, { method: "POST", body: foundForm });
    assert.equal(res1.status, 201);
    assert.equal(res2.status, 201);

    // All items
    const allRes = await fetch(`${baseUrl}/api/items`);
    assert.equal(allRes.status, 200);
    const allBody = await allRes.json();
    assert.equal(allBody.count, 2);

    // Privacy check across all returned items
    const serialized = JSON.stringify(allBody);
    assert.equal(serialized.includes("Room 302"), false);
    assert.equal(serialized.includes("SN-998877"), false);
    assert.equal(serialized.includes("owner@example.com"), false);
    assert.equal(serialized.includes("Locker row B"), false);
    assert.equal(serialized.includes("Initials JR"), false);
    assert.equal(serialized.includes("finder@example.com"), false);

    // Type filter: lost
    const lostRes = await fetch(`${baseUrl}/api/items?type=lost`);
    const lostBody = await lostRes.json();
    assert.equal(lostBody.count, 1);
    assert.equal(lostBody.items[0].itemName, "Silver Laptop");

    // Type filter: found
    const foundRes = await fetch(`${baseUrl}/api/items?type=found`);
    const foundBody = await foundRes.json();
    assert.equal(foundBody.count, 1);
    assert.equal(foundBody.items[0].itemName, "Green Water Bottle");

    // Category filter: electronics
    const catRes = await fetch(`${baseUrl}/api/items?category=electronics`);
    const catBody = await catRes.json();
    assert.equal(catBody.count, 1);
    assert.equal(catBody.items[0].itemName, "Silver Laptop");
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});
