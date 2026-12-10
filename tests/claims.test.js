const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { createApp } = require("../src/appFactory");

const TEST_REVIEWER_CODE = "TEST-REVIEW-SECRET-99";

async function startTestServer(options = {}) {
  const app = createApp({
    reviewerCode: TEST_REVIEWER_CODE,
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

async function createSampleItem(baseUrl, fields) {
  const form = new FormData();
  Object.entries(fields).forEach(([k, v]) => form.append(k, v));
  const res = await fetch(`${baseUrl}/api/items`, { method: "POST", body: form });
  assert.equal(res.status, 201);
  return (await res.json()).item;
}

test("Claims API rejects invalid claims, claiming Lost items, and protects private clues", async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "findit-stage5-"));
  const { server, baseUrl } = await startTestServer({ dataDir });

  try {
    const lostItem = await createSampleItem(baseUrl, {
      reportType: "lost",
      itemName: "Black Wallet",
      category: "wallet-keys",
      description: "Black leather wallet lost near library.",
      date: "2026-12-09",
      approximateLocation: "Central Library",
      exactLocation: "Study table 4",
      privateDetails: "Blue transit card ending in 9912",
      reporterContact: "owner@example.com"
    });

    const foundItem = await createSampleItem(baseUrl, {
      reportType: "found",
      itemName: "Leather Wallet",
      category: "wallet-keys",
      description: "Found a black leather wallet on 2nd floor.",
      date: "2026-12-10",
      approximateLocation: "Central Library 2nd Floor",
      exactLocation: "Under chair #12 near quiet zone",
      privateDetails: "Contains blue transit card 9912 and gym fob",
      reporterName: "FinderPat",
      reporterContact: "finder@example.com"
    });

    // 1. Safe verification questions never leak private clues
    const qRes = await fetch(
      `${baseUrl}/api/claims/questions?foundItemId=${foundItem.id}`
    );
    assert.equal(qRes.status, 200);
    const qBody = await qRes.json();
    assert.equal(qBody.questions.length, 3);
    const qSerialized = JSON.stringify(qBody);
    assert.equal(qSerialized.includes("chair #12"), false);
    assert.equal(qSerialized.includes("9912"), false);
    assert.equal(qSerialized.includes("gym fob"), false);
    assert.equal(qSerialized.includes("finder@example.com"), false);

    // 2. Invalid empty claim payload returns 400
    const badRes = await fetch(`${baseUrl}/api/claims`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        foundItemId: foundItem.id,
        claimantName: "A",
        claimantContact: "x",
        answers: { identifyingDetails: "no" }
      })
    });
    assert.equal(badRes.status, 400);

    // 3. Attempting to claim a Lost item fails with 400
    const claimLostRes = await fetch(`${baseUrl}/api/claims`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        foundItemId: lostItem.id,
        claimantName: "Alex",
        claimantContact: "alex@example.com",
        answers: {
          identifyingDetails: "Blue transit card 9912",
          exactLocationAnswer: "Study table 4"
        }
      })
    });
    assert.equal(claimLostRes.status, 400);

    // 4. Missing exactLocationAnswer when Found item has exactLocation returns 400
    const missingLocRes = await fetch(`${baseUrl}/api/claims`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        foundItemId: foundItem.id,
        claimantName: "Alex",
        claimantContact: "alex@example.com",
        answers: { identifyingDetails: "Blue transit card 9912" }
      })
    });
    assert.equal(missingLocRes.status, 400);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test("Stage 5 enforces authorization, prevents duplicates, and handles unsuccessful & successful recovery", async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "findit-stage5-"));
  const { server, baseUrl } = await startTestServer({ dataDir });

  try {
    const lostItem = await createSampleItem(baseUrl, {
      reportType: "lost",
      itemName: "Silver Keychain",
      category: "wallet-keys",
      description: "Three keys on a silver carabiner.",
      date: "2026-12-09",
      approximateLocation: "Science Building",
      reporterContact: "realowner@example.com"
    });

    const foundItem = await createSampleItem(baseUrl, {
      reportType: "found",
      itemName: "Keys on Carabiner",
      category: "wallet-keys",
      description: "Found a keychain with three metal keys.",
      date: "2026-12-10",
      approximateLocation: "Science Building Lobby",
      exactLocation: "Next to vending machine #2",
      privateDetails: "Has a green plastic tag labeled LAB-4",
      reporterContact: "finder@example.com"
    });

    // 1. Wrong-clue claim (unsuccessful verification test)
    const wrongClaimRes = await fetch(`${baseUrl}/api/claims`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        foundItemId: foundItem.id,
        claimantName: "Wrong Claimant",
        claimantContact: "wrong@example.com",
        answers: {
          identifyingDetails: "Red leather keychain with car key",
          exactLocationAnswer: "Parking lot"
        }
      })
    });
    assert.equal(wrongClaimRes.status, 201);
    const wrongClaimBody = await wrongClaimRes.json();
    assert.equal(wrongClaimBody.claim.status, "Pending");

    // 2. Duplicate claim by same claimantContact is blocked (409)
    const dupContactRes = await fetch(`${baseUrl}/api/claims`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        foundItemId: foundItem.id,
        claimantName: "Wrong Claimant Again",
        claimantContact: "wrong@example.com",
        answers: {
          identifyingDetails: "Trying again with different text",
          exactLocationAnswer: "Parking lot"
        }
      })
    });
    assert.equal(dupContactRes.status, 409);

    // 3. Unauthorized approval attempts MUST fail (401 missing, 403 wrong/claimant code)
    const noAuthApprove = await fetch(
      `${baseUrl}/api/claims/${wrongClaimBody.claim.id}/status`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "Approved" })
      }
    );
    assert.equal(noAuthApprove.status, 401);

    const claimantSelfApprove = await fetch(
      `${baseUrl}/api/claims/${wrongClaimBody.claim.id}/status`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "x-reviewer-code": wrongClaimBody.claimantCode
        },
        body: JSON.stringify({ status: "Approved" })
      }
    );
    assert.equal(claimantSelfApprove.status, 403);

    // Unauthorized inspection fails too
    const unauthInspect = await fetch(
      `${baseUrl}/api/claims/${wrongClaimBody.claim.id}/inspect`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-reviewer-code": "WRONG-CODE"
        },
        body: JSON.stringify({})
      }
    );
    assert.equal(unauthInspect.status, 403);

    // 4. Authorized reviewer inspects wrong claim -> sees Low Match hint and rejects it
    const inspectWrongRes = await fetch(
      `${baseUrl}/api/claims/${wrongClaimBody.claim.id}/inspect`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-reviewer-code": TEST_REVIEWER_CODE
        },
        body: JSON.stringify({})
      }
    );
    assert.equal(inspectWrongRes.status, 200);
    const inspectWrongBody = await inspectWrongRes.json();
    assert.equal(
      inspectWrongBody.claim.clueComparison.clueComparisonLevel,
      "Low Match"
    );

    const rejectRes = await fetch(
      `${baseUrl}/api/claims/${wrongClaimBody.claim.id}/status`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "x-reviewer-code": TEST_REVIEWER_CODE
        },
        body: JSON.stringify({
          status: "Rejected",
          reviewerNote: "Details did not match private clues."
        })
      }
    );
    assert.equal(rejectRes.status, 200);
    assert.equal((await rejectRes.json()).claim.status, "Rejected");

    // Cannot confirm recovery on Rejected claim
    const recoverRejected = await fetch(
      `${baseUrl}/api/claims/${wrongClaimBody.claim.id}/recover`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ claimantCode: wrongClaimBody.claimantCode })
      }
    );
    assert.equal(recoverRejected.status, 400);

    // 5. Real owner submits matching claim linked to Lost item
    const realClaimRes = await fetch(`${baseUrl}/api/claims`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        foundItemId: foundItem.id,
        lostItemId: lostItem.id,
        claimantName: "Real Owner",
        claimantContact: "realowner@example.com",
        answers: {
          identifyingDetails: "Green plastic tag labeled LAB-4",
          exactLocationAnswer: "By vending machine #2 in lobby",
          additionalProof: "Three brass keys on silver ring"
        }
      })
    });
    assert.equal(realClaimRes.status, 201);
    const realClaimBody = await realClaimRes.json();
    const realClaimId = realClaimBody.claim.id;

    // Duplicate claim on same (foundItemId, lostItemId) pair blocked (409)
    const dupPairRes = await fetch(`${baseUrl}/api/claims`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        foundItemId: foundItem.id,
        lostItemId: lostItem.id,
        claimantName: "Another Name",
        claimantContact: "other@example.com",
        answers: {
          identifyingDetails: "Green plastic tag LAB-4",
          exactLocationAnswer: "Vending machine"
        }
      })
    });
    assert.equal(dupPairRes.status, 409);

    // Public GET /api/claims NEVER leaks private clues, answers, contacts, or codes
    const publicClaimsRes = await fetch(`${baseUrl}/api/claims`);
    assert.equal(publicClaimsRes.status, 200);
    const publicClaimsText = JSON.stringify(await publicClaimsRes.json());
    assert.equal(publicClaimsText.includes("LAB-4"), false);
    assert.equal(publicClaimsText.includes("vending machine"), false);
    assert.equal(publicClaimsText.includes("realowner@example.com"), false);
    assert.equal(publicClaimsText.includes(realClaimBody.claimantCode), false);
    assert.equal(publicClaimsText.includes(TEST_REVIEWER_CODE), false);

    // 6. Authorized reviewer inspects real claim -> moves to Under Review -> Approved
    const inspectReal = await fetch(
      `${baseUrl}/api/claims/${realClaimId}/inspect`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-reviewer-code": TEST_REVIEWER_CODE
        },
        body: JSON.stringify({})
      }
    );
    assert.equal(inspectReal.status, 200);
    const inspectRealBody = await inspectReal.json();
    assert.equal(
      inspectRealBody.claim.clueComparison.clueComparisonLevel,
      "Strong Keyword Overlap"
    );

    const underReviewRes = await fetch(
      `${baseUrl}/api/claims/${realClaimId}/status`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "x-reviewer-code": TEST_REVIEWER_CODE
        },
        body: JSON.stringify({ status: "Under Review" })
      }
    );
    assert.equal(underReviewRes.status, 200);
    assert.equal((await underReviewRes.json()).claim.status, "Under Review");

    // Still cannot confirm recovery before Approved
    const earlyRecover = await fetch(
      `${baseUrl}/api/claims/${realClaimId}/recover`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ claimantCode: realClaimBody.claimantCode })
      }
    );
    assert.equal(earlyRecover.status, 400);

    // Approve claim
    const approveRes = await fetch(
      `${baseUrl}/api/claims/${realClaimId}/status`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "x-reviewer-code": TEST_REVIEWER_CODE
        },
        body: JSON.stringify({
          status: "Approved",
          reviewerNote: "Verified LAB-4 tag and vending machine location."
        })
      }
    );
    assert.equal(approveRes.status, 200);
    assert.equal((await approveRes.json()).claim.status, "Approved");

    // Item status is Verification Approved — NOT Recovered yet!
    const preRecoverItem = await (
      await fetch(`${baseUrl}/api/items/${foundItem.id}`)
    ).json();
    assert.equal(preRecoverItem.item.status, "Verification Approved");

    // 7. Unauthorized recovery confirmation fails (403)
    const badRecoverAuth = await fetch(
      `${baseUrl}/api/claims/${realClaimId}/recover`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ claimantCode: "CLM-FAKE0000" })
      }
    );
    assert.equal(badRecoverAuth.status, 403);

    // 8. Authorized recovery confirmation succeeds -> updates Found & Lost items to Recovered
    const recoverRes = await fetch(
      `${baseUrl}/api/claims/${realClaimId}/recover`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ claimantCode: realClaimBody.claimantCode })
      }
    );
    assert.equal(recoverRes.status, 200);
    const recoverBody = await recoverRes.json();
    assert.equal(recoverBody.claim.recoveryConfirmed, true);
    assert.ok(recoverBody.recoveredItemIds.includes(foundItem.id));
    assert.ok(recoverBody.recoveredItemIds.includes(lostItem.id));

    const postFound = await (
      await fetch(`${baseUrl}/api/items/${foundItem.id}`)
    ).json();
    const postLost = await (
      await fetch(`${baseUrl}/api/items/${lostItem.id}`)
    ).json();
    assert.equal(postFound.item.status, "Recovered");
    assert.equal(postLost.item.status, "Recovered");

    // Future claims on already-Recovered item are blocked (409)
    const claimAfterRecovery = await fetch(`${baseUrl}/api/claims`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        foundItemId: foundItem.id,
        claimantName: "Late Claimant",
        claimantContact: "late@example.com",
        answers: {
          identifyingDetails: "Green LAB-4 tag",
          exactLocationAnswer: "Vending machine"
        }
      })
    });
    assert.equal(claimAfterRecovery.status, 409);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test("Dashboard serves Stage 5 Claims & Recovery UI assets", async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "findit-stage5-"));
  const { server, baseUrl } = await startTestServer({ dataDir });

  try {
    const dashHtml = await (await fetch(`${baseUrl}/dashboard.html`)).text();
    assert.match(dashHtml, /id="claims-section"/);
    assert.match(dashHtml, /id="claim-modal"/);
    assert.match(dashHtml, /id="review-modal"/);
    assert.match(dashHtml, /id="recover-modal"/);
    assert.match(dashHtml, /\/js\/claims\.js/);

    assert.equal((await fetch(`${baseUrl}/css/claims.css`)).status, 200);
    assert.equal((await fetch(`${baseUrl}/js/claims.js`)).status, 200);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});
