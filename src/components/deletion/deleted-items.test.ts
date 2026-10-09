import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import {
  DELETED_ITEMS_NAVIGATION_PERMISSIONS,
  buildNavigation,
} from "@/components/app-shell/navigation";
import { getDiscoveryWorkflowCapabilities } from "@/components/discovery/discovery-record";

const ROOT = process.cwd();

test("Task and Note delete controls use only their exact permissions", () => {
  const none = getDiscoveryWorkflowCapabilities([]);
  assert.equal(none.canDeleteTask, false);
  assert.equal(none.canDeleteInternalNote, false);
  assert.equal(
    getDiscoveryWorkflowCapabilities(["TASK_DELETE"]).canDeleteTask,
    true,
  );
  assert.equal(
    getDiscoveryWorkflowCapabilities(["DISCOVERY_INTERNAL_NOTE_DELETE"])
      .canDeleteInternalNote,
    true,
  );
  assert.equal(
    getDiscoveryWorkflowCapabilities(["TASK_EDIT"]).canDeleteTask,
    false,
  );
});

test("Deleted Items navigation requires DELETED_ITEMS_VIEW without role shortcuts", () => {
  const visible = buildNavigation([...DELETED_ITEMS_NAVIGATION_PERMISSIONS]);
  assert.equal(
    visible.flatMap(({ items }) => items).some(({ id }) => id === "deleted-items"),
    true,
  );
  assert.equal(
    buildNavigation(["AUDIT_VIEW"])
      .flatMap(({ items }) => items)
      .some(({ id }) => id === "deleted-items"),
    false,
  );
});

test("supported delete UI confirms recoverable removal and exposes no permanent-delete action", () => {
  const sources = [
    read("src/components/discovery/discovery-detail.tsx"),
    read("src/components/discovery/discovery-tasks.tsx"),
    read("src/components/discovery/discovery-notes.tsx"),
  ].join("\n");
  assert.match(sources, /Move Discovery to Deleted Items\?/);
  assert.match(sources, /Move Task to Deleted Items\?/);
  assert.match(sources, /Move Internal Note to Deleted Items\?/);
  assert.match(sources, /30 days/);
  assert.doesNotMatch(sources, /Delete Permanently|Permanent Delete/);
});

test("Undo uses the real restore API and expires from the server-provided deadline", () => {
  const source = read("src/components/deletion/deletion-undo.tsx");
  assert.match(source, /"Undo"/);
  assert.match(source, /\/api\/deleted-items\/.*\/restore/);
  assert.match(source, /undoUntil/);
  assert.match(source, /setTimeout/);
  assert.doesNotMatch(source, /delay.*delete/i);
});

test("Deleted Items UI presents atomic groups, expired states, and no purge action", () => {
  const source = read("src/components/deletion/deleted-items.tsx");
  assert.match(source, /Restore Group/);
  assert.match(source, /Expired \/ no longer recoverable/);
  assert.match(source, /item\.restoreAvailable/);
  assert.match(source, /currentServerTime/);
  assert.match(source, /memberCount/);
  assert.doesNotMatch(source, /Delete Permanently|Permanent Delete|Purge Now/);
});

function read(path: string) {
  return readFileSync(join(ROOT, path), "utf8");
}
