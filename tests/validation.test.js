const test = require("node:test");
const assert = require("node:assert/strict");
const { validateItemPayload } = require("../src/middleware/validate");
const { detectImageTypeFromBuffer } = require("../src/middleware/upload");

test("validateItemPayload accepts a valid lost item report and separates private fields", () => {
  const result = validateItemPayload({
    reportType: "lost",
    itemName: "Silver Keychain",
    category: "wallet-keys",
    description: "Set of three house keys on a silver carabiner ring.",
    date: "2026-12-01",
    approximateLocation: "Downtown Bus Terminal",
    exactLocation: "Near Gate 4 ticket kiosk",
    privateDetails: "Has a tiny blue brass tag engraved MK",
    reporterName: "Jordan",
    reporterContact: "jordan@example.com"
  });

  assert.equal(result.valid, true);
  assert.equal(result.data.publicFields.itemName, "Silver Keychain");
  assert.equal(result.data.publicFields.approximateLocation, "Downtown Bus Terminal");
  assert.equal(result.data.privateFields.exactLocation, "Near Gate 4 ticket kiosk");
  assert.equal(
    result.data.privateFields.privateDetails,
    "Has a tiny blue brass tag engraved MK"
  );
});

test("validateItemPayload rejects missing or invalid required fields", () => {
  const result = validateItemPayload({
    reportType: "borrowed",
    itemName: "A",
    category: "spaceship",
    description: "Too short",
    date: "2099-01-01",
    approximateLocation: "Hi"
  });

  assert.equal(result.valid, false);
  assert.ok(result.errors.reportType);
  assert.ok(result.errors.itemName);
  assert.ok(result.errors.category);
  assert.ok(result.errors.description);
  assert.ok(result.errors.date);
  assert.ok(result.errors.approximateLocation);
});

test("detectImageTypeFromBuffer identifies JPEG, PNG, WebP and rejects fake images", () => {
  const jpegBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 1, 2, 3, 4, 5, 6, 7]);
  assert.equal(detectImageTypeFromBuffer(jpegBytes), "image/jpeg");

  const pngBytes = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13
  ]);
  assert.equal(detectImageTypeFromBuffer(pngBytes), "image/png");

  const webpBytes = Buffer.concat([
    Buffer.from("RIFF", "ascii"),
    Buffer.from([0x24, 0, 0, 0]),
    Buffer.from("WEBP", "ascii")
  ]);
  assert.equal(detectImageTypeFromBuffer(webpBytes), "image/webp");

  const fakeBytes = Buffer.from("This is plain text disguised as jpg", "utf8");
  assert.equal(detectImageTypeFromBuffer(fakeBytes), null);
});
