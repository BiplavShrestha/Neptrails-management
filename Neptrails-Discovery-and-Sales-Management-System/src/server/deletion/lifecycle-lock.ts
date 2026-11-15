import type { Prisma } from "@prisma/client";

export async function acquireDiscoveryLifecycleLock(
  transaction: Prisma.TransactionClient,
  discoveryId: string,
): Promise<void> {
  await transaction.$executeRaw`
    SELECT pg_advisory_xact_lock(
      hashtextextended(${`discovery-status:${discoveryId}`}, 0)
    )
  `;
}

export async function acquireRecoverableEntityLock(
  transaction: Prisma.TransactionClient,
  entityType: "DiscoveryTask" | "DiscoveryNote",
  entityId: string,
): Promise<void> {
  const namespace =
    entityType === "DiscoveryTask" ? "discovery-task" : "discovery-note";
  await transaction.$executeRaw`
    SELECT pg_advisory_xact_lock(
      hashtextextended(${`${namespace}:${entityId}`}, 0)
    )
  `;
}

export async function acquireCustomScopeLock(
  transaction: Prisma.TransactionClient,
  scope: string,
): Promise<void> {
  await transaction.$executeRaw`
    SELECT pg_advisory_xact_lock(
      hashtextextended(${`custom-data:${scope}`}, 0)
    )
  `;
}
