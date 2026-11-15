import assert from "node:assert/strict";
import test from "node:test";

import {
  formatDiscoveryStatus,
  formatJsonEditorValue,
  parseImageJsonEditor,
} from "./discovery-record";

test("Discovery status labels remain display-only transformations", () => {
  assert.equal(formatDiscoveryStatus("OWNERSHIP_REQUESTED"), "Ownership Requested (legacy)");
  assert.equal(formatDiscoveryStatus("DISCOVERED"), "Discovery");
  assert.equal(formatDiscoveryStatus("OWNERSHIP_CLAIM"), "Phase 2 — Ownership Claim");
});

test("image editors round-trip approved arrays without inventing an item schema", () => {
  const value = ["one.jpg", { url: "two.jpg", source: null }];
  const editor = formatJsonEditorValue(value);
  assert.deepEqual(parseImageJsonEditor(editor, "Photos"), value);
  assert.equal(parseImageJsonEditor("", "Photos"), null);
  assert.equal(parseImageJsonEditor("null", "Photos"), null);
});

test("image editors reject malformed JSON and non-array roots", () => {
  assert.throws(() => parseImageJsonEditor("{", "Photos"), /valid JSON/);
  assert.throws(() => parseImageJsonEditor('{"url":"one"}', "Photos"), /JSON array or null/);
});
