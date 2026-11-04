import assert from "node:assert/strict";
import test from "node:test";

import {
  isCanonicalContactValue,
  normalizeContactNumberKey,
} from "./contact-outcomes";

test("contact number keys ignore display punctuation and an international 00 prefix", () => {
  assert.equal(normalizeContactNumberKey("+977 980-123-4567"), "9779801234567");
  assert.equal(normalizeContactNumberKey("00977 980 123 4567"), "9779801234567");
});

test("canonical contact outcomes compare case-insensitively after trimming", () => {
  assert.equal(isCanonicalContactValue(" no answer ", "No Answer"), true);
  assert.equal(isCanonicalContactValue("Busy", "No Answer"), false);
  assert.equal(isCanonicalContactValue(null, "No Answer"), false);
});
