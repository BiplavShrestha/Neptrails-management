import assert from "node:assert/strict";
import test from "node:test";

import { getDiscoveryWorkflowCapabilities } from "./discovery-record";

test("Discovery workflow controls derive from exact permissions", () => {
  assert.deepEqual(
    getDiscoveryWorkflowCapabilities([
      "SOURCE_VIEW",
      "SOURCE_CREATE",
      "DISCOVERY_STATUS_CHANGE",
    ]),
    {
      canViewSources: true,
      canCreateSource: true,
      canEditSource: false,
      canChangeStatus: true,
      canViewContacts: false,
      canCreateContact: false,
      canEditContact: false,
      canViewTasks: false,
      canCreateTask: false,
      canEditTask: false,
      canAssignTask: false,
      canCompleteTask: false,
      canCancelTask: false,
      canViewVerifications: false,
      canCreateVerification: false,
      canEditVerification: false,
      canViewClaims: false,
      canCreateClaim: false,
      canApproveClaim: false,
      canRejectClaim: false,
      canViewInternalNotes: false,
      canCreateInternalNote: false,
      canEditInternalNote: false,
      canDeleteTask: false,
      canDeleteInternalNote: false,
    },
  );
  assert.deepEqual(getDiscoveryWorkflowCapabilities([]), {
    canViewSources: false,
    canCreateSource: false,
    canEditSource: false,
    canChangeStatus: false,
    canViewContacts: false,
    canCreateContact: false,
    canEditContact: false,
    canViewTasks: false,
    canCreateTask: false,
    canEditTask: false,
    canAssignTask: false,
    canCompleteTask: false,
    canCancelTask: false,
    canViewVerifications: false,
    canCreateVerification: false,
    canEditVerification: false,
    canViewClaims: false,
    canCreateClaim: false,
    canApproveClaim: false,
    canRejectClaim: false,
    canViewInternalNotes: false,
    canCreateInternalNote: false,
    canEditInternalNote: false,
    canDeleteTask: false,
    canDeleteInternalNote: false,
  });
});
