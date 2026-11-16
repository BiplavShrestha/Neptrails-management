import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { getDiscoveryWorkflowCapabilities } from "@/components/discovery/discovery-record";

const PROJECT_ROOT = process.cwd();

test("Internal Note capabilities use only their exact permissions", () => {
  const none = getDiscoveryWorkflowCapabilities([]);
  assert.equal(none.canViewInternalNotes, false);
  assert.equal(none.canCreateInternalNote, false);
  assert.equal(none.canEditInternalNote, false);
  assert.equal(none.canDeleteTask, false);
  assert.equal(none.canDeleteInternalNote, false);

  assert.equal(
    getDiscoveryWorkflowCapabilities(["DISCOVERY_INTERNAL_NOTE_VIEW"])
      .canViewInternalNotes,
    true,
  );
  assert.equal(
    getDiscoveryWorkflowCapabilities(["DISCOVERY_INTERNAL_NOTE_CREATE"])
      .canCreateInternalNote,
    true,
  );
  assert.equal(
    getDiscoveryWorkflowCapabilities(["DISCOVERY_INTERNAL_NOTE_EDIT"])
      .canEditInternalNote,
    true,
  );
  assert.equal(
    getDiscoveryWorkflowCapabilities(["DISCOVERY_INTERNAL_NOTE_DELETE"])
      .canViewInternalNotes,
    false,
  );
});

test("Internal Notes UI is private and uses the recoverable deletion workflow", () => {
  const source = readSource("src/components/discovery/discovery-notes.tsx");
  assert.match(source, />Internal Notes</);
  assert.match(source, /Visible to authorized internal staff only\./);
  assert.match(source, />Add Note</);
  assert.match(source, />Edit</);
  assert.match(source, />Delete</);
  assert.match(source, /Move Internal Note to Deleted Items\?/);
  assert.doesNotMatch(source, /method:\s*["']DELETE["']/);
});

test("Audit UI exposes approved filters and expandable sanitized JSON detail without mutations", () => {
  const source = readSource("src/components/audit/audit-viewer.tsx");
  for (const label of [
    "Action",
    "Entity Type",
    "Actor",
    "From Date",
    "To Date",
    "Old Value",
    "New Value",
    "Metadata",
    "Inspect JSON",
  ]) {
    assert.equal(source.includes(label), true, `${label} should be present`);
  }
  assert.match(source, /Sensitive JSON keys are redacted/);
  assert.doesNotMatch(source, /method:\s*["'](?:POST|PATCH|PUT|DELETE)["']/);
});

function readSource(path: string) {
  return readFileSync(join(PROJECT_ROOT, path), "utf8");
}
