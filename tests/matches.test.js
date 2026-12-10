const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { createApp } = require("../src/appFactory");
const {
  runRuleBasedMatching,
  findMatches
} = require("../src/services/aiService");

async function startTestServer(options = {}) {
  const app = createApp(options);
  return new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => {
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${server.address().port}`
      });
    });
  });
}

async function submitTestItem(baseUrl, fields) {
  const form = new FormData();
  Object.entries(fields).forEach(([key, val]) => {
    form.append(key, val);
  });
  const res = await fetch(`${baseUrl}/api/items`, { method: "POST", body: form });
  assert.equal(res.status, 201);
  return (await res.json()).item;
}

test("Rule-based matching matches similar Lost and Found items with clear reasons", () => {
  const items = [
    {
      id: "lost_1",
      reportType: "lost",
      itemName: "Black Leather Wallet",
      category: "wallet-keys",
      description: "Bi-fold black leather wallet with slight wear.",
      date: "2026-12-09",
      approximateLocation: "Central Library 2nd Floor"
    },
    {
      id: "found_1",
      reportType: "found",
      itemName: "Dark Leather Bifold Wallet",
      category: "wallet-keys",
      description: "Found a black leather wallet near reading tables.",
      date: "2026-12-10",
      approximateLocation: "Library Reading Room"
    }
  ];

  const matches = runRuleBasedMatching(items);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].lostItem.id, "lost_1");
  assert.equal(matches[0].foundItem.id, "found_1");
  assert.ok(matches[0].score >= 60);
  assert.match(matches[0].matchLabel, /Possible Match/i);
  assert.ok(matches[0].reasons.length >= 3);
});

test("Rule-based matching excludes unrelated items", () => {
  const items = [
    {
      id: "lost_laptop",
      reportType: "lost",
      itemName: "Silver Laptop",
      category: "electronics",
      description: "13-inch silver laptop in a grey sleeve.",
      date: "2026-12-08",
      approximateLocation: "Engineering Hall"
    },
    {
      id: "found_bottle",
      reportType: "found",
      itemName: "Green Water Bottle",
      category: "other",
      description: "Insulated green bottle with metal cap.",
      date: "2026-12-09",
      approximateLocation: "Campus Gym"
    },
    {
      id: "found_headphones",
      reportType: "found",
      itemName: "White Earbuds",
      category: "electronics",
      description: "Small wireless earbuds in charging case.",
      date: "2026-12-08",
      approximateLocation: "Sports Field"
    }
  ];

  const matches = runRuleBasedMatching(items);
  assert.equal(matches.length, 0);
});

test("Matching never pairs Lost-to-Lost or Found-to-Found items", () => {
  const onlyLost = [
    {
      id: "lost_a",
      reportType: "lost",
      itemName: "Black Leather Wallet",
      category: "wallet-keys",
      description: "Black leather wallet lost near library.",
      date: "2026-12-10",
      approximateLocation: "Central Library"
    },
    {
      id: "lost_b",
      reportType: "lost",
      itemName: "Black Leather Wallet",
      category: "wallet-keys",
      description: "Black leather wallet lost near library.",
      date: "2026-12-10",
      approximateLocation: "Central Library"
    }
  ];

  assert.equal(runRuleBasedMatching(onlyLost).length, 0);

  const onlyFound = onlyLost.map((item, idx) => ({
    ...item,
    id: `found_${idx}`,
    reportType: "found"
  }));

  assert.equal(runRuleBasedMatching(onlyFound).length, 0);
});

test("Missing Gemini API key falls back honestly to rule-based matching", async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "findit-stage4-"));
  const { server, baseUrl } = await startTestServer({
    dataDir,
    geminiApiKey: ""
  });

  try {
    await submitTestItem(baseUrl, {
      reportType: "lost",
      itemName: "Water Bottle",
      category: "accessories",
      description: "Blue stainless steel water bottle with black cap.",
      date: "2026-12-10",
      approximateLocation: "2nd floor library",
      exactLocation: "Table 14 near window",
      privateDetails: "Sticker on bottom says K9",
      reporterContact: "lostowner@example.com"
    });

    await submitTestItem(baseUrl, {
      reportType: "found",
      itemName: "Blue Water Bottle",
      category: "accessories",
      description: "Stainless steel water bottle found in library.",
      date: "2026-12-10",
      approximateLocation: "Library 2nd floor",
      exactLocation: "Behind printer station",
      privateDetails: "Dented base and K9 sticker",
      reporterContact: "finder@example.com"
    });

    const res = await fetch(`${baseUrl}/api/matches`);
    assert.equal(res.status, 200);
    const body = await res.json();

    assert.equal(body.engine, "rule-based");
    assert.equal(body.geminiStatus, "not-configured");
    assert.equal(body.fallbackUsed, false);
    assert.equal(body.count, 1);
    assert.ok(body.matches[0].score >= 60);
    assert.match(body.matches[0].matchLabel, /Possible Match/i);

    // Privacy check: private clues & contacts must NEVER appear
    const serialized = JSON.stringify(body);
    assert.equal(serialized.includes("Table 14"), false);
    assert.equal(serialized.includes("Behind printer"), false);
    assert.equal(serialized.includes("K9 sticker"), false);
    assert.equal(serialized.includes("lostowner@example.com"), false);
    assert.equal(serialized.includes("finder@example.com"), false);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test("Gemini integration sends NO private clues and falls back when Gemini fails", async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "findit-stage4-"));
  let capturedPrompt = "";

  const mockWorkingGemini = {
    models: {
      async generateContent({ contents }) {
        capturedPrompt = contents;
        // Dynamically extract the real generated IDs from the prompt payload
        const lostMatch = contents.match(/LOST ITEMS:\s*(\[[\s\S]*?\])\nFOUND ITEMS:/);
        const foundMatch = contents.match(/FOUND ITEMS:\s*(\[[\s\S]*?\])/);
        const lostList = JSON.parse(lostMatch[1]);
        const foundList = JSON.parse(foundMatch[1]);

        return {
          text: JSON.stringify({
            matches: [
              {
                lostId: lostList[0].id,
                foundId: foundList[0].id,
                score: 88,
                reasons: [
                  "Both reports describe a black phone near the library on 2026-12-10."
                ]
              }
            ]
          })
        };
      }
    }
  };

  const fakeApiKey = "test-secret-gemini-key-never-expose";
  const workingApp = await startTestServer({
    dataDir,
    geminiApiKey: fakeApiKey,
    geminiClient: mockWorkingGemini
  });

  try {
    const lost = await submitTestItem(workingApp.baseUrl, {
      reportType: "lost",
      itemName: "Phone",
      category: "electronics",
      description: "Black smartphone in clear protective case.",
      date: "2026-12-10",
      approximateLocation: "2nd floor library",
      exactLocation: "Study carrel 8B",
      privateDetails: "Lock screen has orange tabby cat photo",
      reporterContact: "secret-owner@example.com"
    });

    await submitTestItem(workingApp.baseUrl, {
      reportType: "found",
      itemName: "Black Smartphone",
      category: "electronics",
      description: "Found a black smartphone with clear case.",
      date: "2026-12-10",
      approximateLocation: "Library 2nd floor",
      exactLocation: "On charging counter",
      privateDetails: "IMEI ends in 7731",
      reporterContact: "secret-finder@example.com"
    });

    const postRes = await fetch(`${workingApp.baseUrl}/api/matches/find`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ itemId: lost.id })
    });
    assert.equal(postRes.status, 200);
    const postBody = await postRes.json();

    assert.equal(postBody.engine, "gemini");
    assert.equal(postBody.geminiStatus, "connected");
    assert.equal(postBody.fallbackUsed, false);
    assert.equal(postBody.count, 1);
    assert.equal(postBody.matches[0].score, 88);

    // Ensure private clues and contacts were NEVER sent to Gemini
    assert.equal(capturedPrompt.includes("Study carrel 8B"), false);
    assert.equal(capturedPrompt.includes("orange tabby cat"), false);
    assert.equal(capturedPrompt.includes("IMEI ends in 7731"), false);
    assert.equal(capturedPrompt.includes("secret-owner@example.com"), false);
    assert.equal(capturedPrompt.includes("secret-finder@example.com"), false);

    // Ensure API key is NEVER leaked in response
    const serialized = JSON.stringify(postBody);
    assert.equal(serialized.includes(fakeApiKey), false);
  } finally {
    await new Promise((resolve) => workingApp.server.close(resolve));
  }

  // Now simulate Gemini failing against the same stored items -> fallback to rule-based
  const failingGemini = {
    models: {
      async generateContent() {
        throw new Error("Simulated Gemini 503 outage");
      }
    }
  };

  const fallbackApp = await startTestServer({
    dataDir,
    geminiApiKey: fakeApiKey,
    geminiClient: failingGemini
  });

  try {
    const res = await fetch(`${fallbackApp.baseUrl}/api/matches`);
    assert.equal(res.status, 200);
    const body = await res.json();

    assert.equal(body.engine, "rule-based-fallback");
    assert.equal(body.geminiStatus, "unavailable");
    assert.equal(body.fallbackUsed, true);
    assert.equal(body.count, 1);
    assert.equal(body.matches[0].engine, "rule-based-fallback");
    assert.equal(JSON.stringify(body).includes(fakeApiKey), false);
  } finally {
    await new Promise((resolve) => fallbackApp.server.close(resolve));
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test("Matching API validates inputs and Dashboard includes Possible Matches assets", async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "findit-stage4-"));
  const { server, baseUrl } = await startTestServer({
    dataDir,
    geminiApiKey: ""
  });

  try {
    const badScore = await fetch(`${baseUrl}/api/matches?minScore=999`);
    assert.equal(badScore.status, 400);

    const missingItem = await fetch(`${baseUrl}/api/matches/find`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ itemId: "item_nonexistent" })
    });
    assert.equal(missingItem.status, 404);

    const dashRes = await fetch(`${baseUrl}/dashboard.html`);
    assert.equal(dashRes.status, 200);
    const dashHtml = await dashRes.text();
    assert.match(dashHtml, /id="possible-matches-section"/);
    assert.match(dashHtml, /\/js\/matches\.js/);

    const cssRes = await fetch(`${baseUrl}/css/matches.css`);
    assert.equal(cssRes.status, 200);

    const jsRes = await fetch(`${baseUrl}/js/matches.js`);
    assert.equal(jsRes.status, 200);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test("findMatches handles empty dataset cleanly", async () => {
  const result = await findMatches({ items: [], apiKey: "" });
  assert.equal(result.count, 0);
  assert.equal(result.matches.length, 0);
  assert.equal(result.geminiStatus, "not-configured");
});
