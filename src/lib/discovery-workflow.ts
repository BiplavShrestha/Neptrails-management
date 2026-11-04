// DISCOVERED remains the stored identifier for the initial Discovery state.
// Legacy values remain in Prisma solely to preserve historical evidence.
export const ACTIVE_DISCOVERY_STATUSES = [
  "DISCOVERED", "VERIFICATION_CONTACT", "OWNERSHIP_CLAIM", "MAKING_BOOKABLE",
] as const;
export type ActiveDiscoveryStatus = (typeof ACTIVE_DISCOVERY_STATUSES)[number];
export const CURRENT_DISCOVERY_STATUSES = [...ACTIVE_DISCOVERY_STATUSES, "REJECTED"] as const;
export type CurrentDiscoveryStatus = (typeof CURRENT_DISCOVERY_STATUSES)[number];
export const LEGACY_DISCOVERY_STATUSES = [
  "VERIFIED", "PUBLISHED", "CONTACTED", "FOLLOW_UP", "INTERESTED",
  "OWNERSHIP_REQUESTED", "OWNERSHIP_TAKEN", "ONBOARDING", "LISTED", "BOOKABLE",
  "NOT_INTERESTED", "UNREACHABLE", "REMOVAL_REQUESTED", "REMOVED", "INVALID", "DUPLICATE",
] as const;
export const EXCLUDED_DISCOVERY_STATUSES = ["REMOVED", "INVALID", "DUPLICATE"] as const;
export const ACTIVE_DISCOVERY_WHERE = {
  deletedAt: null, status: { in: [...ACTIVE_DISCOVERY_STATUSES] },
};
export const CURRENT_DISCOVERY_WHERE = {
  deletedAt: null, status: { in: [...CURRENT_DISCOVERY_STATUSES] },
};
export function isActiveDiscoveryStatus(value: string): value is ActiveDiscoveryStatus {
  return ACTIVE_DISCOVERY_STATUSES.some((status) => status === value);
}
export function isCurrentDiscoveryStatus(value: string): value is CurrentDiscoveryStatus {
  return CURRENT_DISCOVERY_STATUSES.some((status) => status === value);
}
export function rejectedFromStatus(
  currentStatus: string,
  latestHistory: { previousStatus: string | null; newStatus: string } | null | undefined,
): ActiveDiscoveryStatus | null {
  if (currentStatus !== "REJECTED" || latestHistory?.newStatus !== "REJECTED") return null;
  const previousStatus = latestHistory.previousStatus;
  return previousStatus && isActiveDiscoveryStatus(previousStatus) ? previousStatus : null;
}
export const WORKFLOW_LABELS: Record<CurrentDiscoveryStatus, string> = {
  DISCOVERED: "Discovery",
  VERIFICATION_CONTACT: "Phase 1 — Verification & Contact",
  OWNERSHIP_CLAIM: "Phase 2 — Ownership Claim",
  MAKING_BOOKABLE: "Phase 3 — Making Bookable",
  REJECTED: "Rejected",
};
export function formatWorkflowStatus(status: string): string {
  if (isCurrentDiscoveryStatus(status)) return WORKFLOW_LABELS[status];
  const label = status.toLowerCase().split("_").map((part) => part[0]?.toUpperCase() + part.slice(1)).join(" ");
  return `${label} (legacy)`;
}
export function canReviewWorkflowMigration(user: { roles: readonly { name: string }[] }): boolean {
  return user.roles.some(({ name }) => name === "SUPER_ADMIN" || name === "ADMIN");
}
