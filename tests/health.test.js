const test = require("node:test");
const assert = require("node:assert/strict");
const { createApp } = require("../src/appFactory");
const vercelApp = require("../src/app");

async function startTestServer() {
  const app = createApp();
  return new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => {
      const address = server.address();
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${address.port}`
      });
    });
  });
}

test("GET /api/health returns ok and honest local mode status", async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);

    const body = await res.json();
    assert.equal(body.status, "ok");
    assert.equal(body.service, "FindIt AI");
    assert.equal(body.mode, "local");
    assert.equal(body.integrations.database, "local-dev-mode");
    assert.equal(body.integrations.storage, "local-dev-mode");
    assert.match(body.integrations.ai, /rule-based/i);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("GET / serves the FindIt AI home page HTML", async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    const res = await fetch(`${baseUrl}/`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type") || "", /text\/html/i);

    const html = await res.text();
    assert.match(html, /FindIt AI/);
    assert.match(html, /Report Lost Item/);
    assert.match(html, /Report Found Item/);
    assert.match(html, /How FindIt AI Works/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("GET /api/unknown returns clean JSON 404", async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    const res = await fetch(`${baseUrl}/api/does-not-exist`);
    assert.equal(res.status, 404);
    const body = await res.json();
    assert.equal(body.error, "API endpoint not found");
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("src/app.js default export is a callable Express app for Vercel", async () => {
  assert.equal(typeof vercelApp, "function");

  const server = await new Promise((resolve) => {
    const s = vercelApp.listen(0, "127.0.0.1", () => resolve(s));
  });

  try {
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const body = await healthRes.json();
    assert.equal(body.status, "ok");

    const homeRes = await fetch(`${baseUrl}/`);
    assert.equal(homeRes.status, 200);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
