import { CURRENT_DISCOVERY_STATUSES, LEGACY_DISCOVERY_STATUSES, formatWorkflowStatus, type ActiveDiscoveryStatus } from "@/lib/discovery-workflow";

export const DISCOVERY_STATUSES = CURRENT_DISCOVERY_STATUSES;

export type DiscoveryStatusValue = (typeof CURRENT_DISCOVERY_STATUSES)[number] | (typeof LEGACY_DISCOVERY_STATUSES)[number];

export type DiscoveryRelationOption = {
  id: string;
  name: string;
  slug: string;
  isActive: boolean;
  geographicContext?: string | null;
};

export type DiscoveryOptions = {
  types: DiscoveryRelationOption[];
  areas: DiscoveryRelationOption[];
  trailRoutes?: DiscoveryRelationOption[];
};

export type DiscoveryLocation = {
  latitude: number;
  longitude: number;
};

export type DiscoveryDetailRecord = {
  id: string;
  fid: number;
  onboardingLikelihood: number | null;
  finalpointFid: string | null;
  sourceDiscoveryId: string | null;
  name: string | null;
  propertyName: string | null;
  ownerContactName?: string | null;
  typeId: string | null;
  type: DiscoveryRelationOption | null;
  phone: string | null;
  address: string | null;
  details: string | null;
  areaId: string | null;
  area: DiscoveryRelationOption | null;
  areaAssignmentStatus: "DETECTING" | "VERIFIED" | "NEEDS_VERIFICATION" | "UNASSIGNED";
  areaAssignmentSource: "OSM" | "MANUAL" | null;
  locationRevision: number;
  trailRoutes?: string[];
  assignedTrailRoutes?: DiscoveryRelationOption[];
  location: DiscoveryLocation | null;
  photos: unknown;
  discoveryListingImages: unknown;
  informationImages: unknown;
  status: DiscoveryStatusValue;
  rejectedFromStatus?: ActiveDiscoveryStatus | null;
  ownerName: string | null;
  ownerPhone: string | null;
  createdAt: string;
  updatedAt: string;
};

export type DiscoveryMutationPayload = {
  trailRouteIds?: string[];
  ownerContactName: string | null;
  onboardingLikelihood: number | null;
  finalpointFid: string | null;
  name: string | null;
  propertyName: string | null;
  typeId: string | null;
  phone: string | null;
  address: string | null;
  details: string | null;
  areaId?: string | null;
  location: DiscoveryLocation | null;
  photos?: unknown[] | null;
  discoveryListingImages?: unknown[] | null;
  informationImages?: unknown[] | null;
};

export type DiscoverySourceRecord = {
  id: string;
  discoveryId: string;
  sourceType: string;
  sourceUrl: string | null;
  externalReference: string | null;
  collectedAt: string | null;
  notes: string | null;
  createdBy: { id: string; name: string } | null;
  createdAt: string;
  updatedAt: string;
};

export type StatusHistoryRecord = {
  id: string;
  previousStatus: DiscoveryStatusValue | null;
  newStatus: DiscoveryStatusValue;
  reason: string | null;
  changedAt: string;
  changedBy: { id: string; name: string } | null;
};

export type StatusTransitionOption = {
  status: DiscoveryStatusValue;
  reasonRequired: boolean;
};

export type PreviousStatusTransitionOption = StatusTransitionOption & { historyId: string };

export type ContactLogRecord = {
  id: string;
  discoveryId: string;
  contactedAt: string;
  contactMode: string;
  contactNumber: string | null;
  attemptState: string | null;
  outcome: string | null;
  purpose: string | null;
  details: string | null;
  statusHistoryId: string | null;
  statusHistory: {
    id: string;
    previousStatus: DiscoveryStatusValue | null;
    newStatus: DiscoveryStatusValue;
    reason: string | null;
    changedAt: string;
  } | null;
  createdBy: { id: string; name: string } | null;
  createdAt: string;
  updatedAt: string;
};

export type DiscoveryTaskStatusValue = "PENDING" | "COMPLETED" | "CANCELLED";

export type TaskAssigneeOption = {
  id: string;
  name: string;
  email: string;
};

export type DiscoveryTaskRecord = {
  id: string;
  discoveryId: string;
  title: string;
  description: string | null;
  taskType: string | null;
  assignedToId: string | null;
  assignedTo: TaskAssigneeOption | null;
  createdBy: { id: string; name: string } | null;
  dueAt: string | null;
  status: DiscoveryTaskStatusValue;
  completedAt: string | null;
  completionNote: string | null;
  isOverdue: boolean;
  createdAt: string;
  updatedAt: string;
};

export type VerificationResultValue = "VERIFIED" | "FAILED" | "NEEDS_REVIEW";

export type DiscoveryVerificationRecord = {
  id: string;
  discoveryId: string;
  verificationType: string;
  result: VerificationResultValue;
  notes: string | null;
  verifiedAt: string;
  verifiedBy: { id: string; name: string } | null;
  createdAt: string;
  updatedAt: string;
};

export type DiscoveryClaimStatusValue =
  | "PENDING"
  | "APPROVED"
  | "REJECTED"
  | "CANCELLED";

export type DiscoveryClaimRecord = {
  id: string;
  discoveryId: string;
  requestedOwnerName: string;
  requestedOwnerPhone: string | null;
  requestedOwnerEmail: string | null;
  requestedOwnerRole: string | null;
  claimStatus: DiscoveryClaimStatusValue;
  requestNotes: string | null;
  requestedAt: string;
  reviewedById: string | null;
  reviewedBy: { id: string; name: string } | null;
  reviewedAt: string | null;
  reviewNotes: string | null;
  rejectionReason: string | null;
  createdById: string | null;
  createdBy: { id: string; name: string } | null;
  createdAt: string;
  updatedAt: string;
};

export type DiscoveryNoteRecord = {
  id: string;
  noteType: string | null;
  content: string;
  createdBy: { id: string; name: string } | null;
  updatedBy: { id: string; name: string } | null;
  createdAt: string;
  updatedAt: string;
};

export function getDiscoveryWorkflowCapabilities(
  permissions: readonly string[],
) {
  const permissionSet = new Set(permissions);
  return {
    canViewSources: permissionSet.has("SOURCE_VIEW"),
    canCreateSource: permissionSet.has("SOURCE_CREATE"),
    canEditSource: permissionSet.has("SOURCE_EDIT"),
    canChangeStatus: permissionSet.has("DISCOVERY_STATUS_CHANGE"),
    canViewContacts: permissionSet.has("CONTACT_VIEW"),
    canCreateContact: permissionSet.has("CONTACT_CREATE"),
    canEditContact: permissionSet.has("CONTACT_EDIT"),
    canViewTasks: permissionSet.has("TASK_VIEW"),
    canCreateTask: permissionSet.has("TASK_CREATE"),
    canEditTask: permissionSet.has("TASK_EDIT"),
    canAssignTask: permissionSet.has("TASK_ASSIGN"),
    canCompleteTask: permissionSet.has("TASK_COMPLETE"),
    canCancelTask: permissionSet.has("TASK_CANCEL"),
    canViewVerifications: permissionSet.has("VERIFICATION_VIEW"),
    canCreateVerification: permissionSet.has("VERIFICATION_CREATE"),
    canEditVerification: permissionSet.has("VERIFICATION_EDIT"),
    canViewClaims: permissionSet.has("CLAIM_VIEW"),
    canCreateClaim: permissionSet.has("CLAIM_CREATE"),
    canApproveClaim: permissionSet.has("CLAIM_APPROVE"),
    canRejectClaim: permissionSet.has("CLAIM_REJECT"),
    canViewInternalNotes: permissionSet.has("DISCOVERY_INTERNAL_NOTE_VIEW"),
    canCreateInternalNote: permissionSet.has("DISCOVERY_INTERNAL_NOTE_CREATE"),
    canEditInternalNote: permissionSet.has("DISCOVERY_INTERNAL_NOTE_EDIT"),
    canDeleteTask: permissionSet.has("TASK_DELETE"),
    canDeleteInternalNote: permissionSet.has("DISCOVERY_INTERNAL_NOTE_DELETE"),
  };
}

export const formatDiscoveryStatus = formatWorkflowStatus;

export function formatJsonEditorValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  return JSON.stringify(value, null, 2);
}

export function parseImageJsonEditor(
  value: string,
  label: string,
): unknown[] | null {
  const trimmed = value.trim();
  if (!trimmed || trimmed === "null") return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new Error(`${label} must be valid JSON.`);
  }
  if (!Array.isArray(parsed)) {
    throw new Error(`${label} must be a JSON array or null.`);
  }
  return parsed;
}
