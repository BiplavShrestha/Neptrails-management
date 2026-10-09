import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { updateDiscoveryRequestSchema } from "@/app/api/discoveries/request";

import { getDiscoveryWorkflowCapabilities } from "./discovery-record";

const verificationUi = readFileSync(
  new URL("./discovery-verifications.tsx", import.meta.url),
  "utf8",
);
const claimUi = readFileSync(
  new URL("./discovery-claims.tsx", import.meta.url),
  "utf8",
);

test("Verification and Claim sections require their exact view permissions", () => {
  const none = getDiscoveryWorkflowCapabilities([]);
  assert.equal(none.canViewVerifications, false);
  assert.equal(none.canViewClaims, false);
  const allowed = getDiscoveryWorkflowCapabilities([
    "VERIFICATION_VIEW",
    "CLAIM_VIEW",
  ]);
  assert.equal(allowed.canViewVerifications, true);
  assert.equal(allowed.canViewClaims, true);
  assert.equal(allowed.canCreateVerification, false);
  assert.equal(allowed.canCreateClaim, false);
});

test("create, edit, approve, and reject controls use independent permissions", () => {
  const capabilities = getDiscoveryWorkflowCapabilities([
    "VERIFICATION_CREATE",
    "CLAIM_APPROVE",
  ]);
  assert.equal(capabilities.canCreateVerification, true);
  assert.equal(capabilities.canEditVerification, false);
  assert.equal(capabilities.canCreateClaim, false);
  assert.equal(capabilities.canApproveClaim, true);
  assert.equal(capabilities.canRejectClaim, false);
});

test("review UI limits actions to pending Claims and exposes no delete controls", () => {
  assert.match(claimUi, /claim\.claimStatus === "PENDING"/);
  assert.match(claimUi, /Move Discovery to Ownership Taken/);
  assert.doesNotMatch(claimUi, />Delete</);
  assert.doesNotMatch(verificationUi, />Delete</);
  assert.doesNotMatch(claimUi, />Cancel Claim</);
});

test("generic Discovery edit still rejects owner and status changes", () => {
  assert.equal(updateDiscoveryRequestSchema.safeParse({ ownerName: "Owner" }).success, false);
  assert.equal(updateDiscoveryRequestSchema.safeParse({ ownerPhone: "9800000000" }).success, false);
  assert.equal(updateDiscoveryRequestSchema.safeParse({ status: "OWNERSHIP_TAKEN" }).success, false);
});
