import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { updateDiscoveryRequestSchema } from "@/app/api/discoveries/request";

import { getDiscoveryWorkflowCapabilities } from "./discovery-record";

const contactUi = readFileSync(
  new URL("./contact-logs.tsx", import.meta.url),
  "utf8",
);
const taskUi = readFileSync(
  new URL("./discovery-tasks.tsx", import.meta.url),
  "utf8",
);

test("Contact and Task sections are gated by their exact view permissions", () => {
  const none = getDiscoveryWorkflowCapabilities([]);
  assert.equal(none.canViewContacts, false);
  assert.equal(none.canViewTasks, false);

  const allowed = getDiscoveryWorkflowCapabilities(["CONTACT_VIEW", "TASK_VIEW"]);
  assert.equal(allowed.canViewContacts, true);
  assert.equal(allowed.canViewTasks, true);
  assert.equal(allowed.canCreateContact, false);
  assert.equal(allowed.canCreateTask, false);
});

test("Task assignment controls require TASK_ASSIGN independently", () => {
  assert.equal(
    getDiscoveryWorkflowCapabilities(["TASK_CREATE", "TASK_EDIT"])
      .canAssignTask,
    false,
  );
  assert.equal(
    getDiscoveryWorkflowCapabilities(["TASK_ASSIGN"]).canAssignTask,
    true,
  );
  assert.match(taskUi, /canAssign \? <FormField label="Assignee">/);
});

test("engagement UI exposes dedicated actions and recoverable Task deletion", () => {
  assert.doesNotMatch(contactUi, />Delete</);
  assert.match(taskUi, />Delete</);
  assert.match(taskUi, /Move Task to Deleted Items\?/);
  assert.doesNotMatch(taskUi, /method:\s*["']DELETE["']/);
  assert.match(taskUi, />Complete</);
  assert.match(taskUi, />Cancel</);
  assert.doesNotMatch(taskUi, /label="Status"/);
  assert.match(contactUi, /status-options/);
});

test("Contact logging captures the attempted number and canonical dashboard outcomes", () => {
  assert.match(contactUi, /label="Contact Number"/);
  assert.match(contactUi, /Number used for this attempt/);
  assert.match(contactUi, /CONTACT_ATTEMPT_STATES/);
  assert.match(contactUi, /CONTACT_OUTCOMES/);
});

test("generic Discovery edit remains status and ownership protected", () => {
  assert.equal(updateDiscoveryRequestSchema.safeParse({ status: "CONTACTED" }).success, false);
  assert.equal(updateDiscoveryRequestSchema.safeParse({ ownerName: "Owner" }).success, false);
  assert.equal(updateDiscoveryRequestSchema.safeParse({ ownerPhone: "9800000000" }).success, false);
});
