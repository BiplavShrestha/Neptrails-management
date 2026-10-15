import { Prisma, type PrismaClient } from "@prisma/client";

import {
  assertPasswordChangeState,
  assertPermission,
} from "@/server/auth/current-user";
import {
  DELETE_RECOVERY_DAYS,
  DELETE_UNDO_SECONDS,
} from "@/server/auth/config";
import { AuthError } from "@/server/auth/errors";
import { authUserSelect, toAuthUser } from "@/server/auth/permissions";
import type { AuthUser } from "@/server/auth/types";

import {
  acquireCustomScopeLock,
  acquireDiscoveryLifecycleLock,
  acquireRecoverableEntityLock,
} from "./lifecycle-lock";

export const SUPPORTED_DELETION_ENTITY_TYPES = [
  "Discovery",
  "DiscoveryTask",
  "DiscoveryNote",
  "ContactCall",
  "CustomTable",
  "CustomField",
  "CustomRecord",
  "CustomRelation",
  "CustomRelationValue",
] as const;

export type SupportedDeletionEntityType =
  (typeof SUPPORTED_DELETION_ENTITY_TYPES)[number];

export type SoftDeleteTarget = {
  entityType: SupportedDeletionEntityType;
  entityId: string;
  discoveryId?: string;
  tableId?: string;
  relationId?: string;
};

export type SoftDeleteResult = {
  deletionRecordId: string;
  deletionGroupId: string | null;
  entityType: SupportedDeletionEntityType;
  entityId: string;
  displayName: string;
  deletedAt: Date;
  purgeAfter: Date;
  undoUntil: Date;
};

export type DeletedItemListInput = {
  page?: number;
  pageSize?: number;
  entityType?: string;
  deletedById?: string;
  dateFrom?: Date;
  dateTo?: Date;
  search?: string;
  recoveryState?: "all" | "recoverable" | "expired";
};

type LoadedEntity = {
  entityType: SupportedDeletionEntityType;
  id: string;
  discoveryId: string;
  tableId?: string;
  relationId?: string;
  sourceRecordId?: string;
  targetRecordId?: string;
  fieldKey?: string;
  displayName: string;
  deletedAt: Date | null;
  deletedById: string | null;
  purgeAfter: Date | null;
  updatedAt: Date;
};

type DeletionMember = {
  id: string;
  entityType: string;
  entityId: string;
  displayName: string | null;
  deletionGroupId: string | null;
  deletedAt: Date;
  deletedById: string | null;
  purgeAfter: Date;
  restoredAt: Date | null;
  permanentlyDeletedAt: Date | null;
};

const MAX_PAGE = 100_000;
const MAX_PAGE_SIZE = 100;
const MAX_SEARCH_LENGTH = 500;

const deletedItemSelect = Prisma.validator<Prisma.DeletionRecordSelect>()({
  id: true,
  entityType: true,
  entityId: true,
  displayName: true,
  deletedAt: true,
  purgeAfter: true,
  deletedBy: { select: { id: true, name: true, email: true } },
  deletionGroup: {
    select: {
      id: true,
      groupType: true,
      description: true,
      _count: { select: { records: true } },
      records: {
        select: {
          entityType: true,
          purgeAfter: true,
          restoredAt: true,
          permanentlyDeletedAt: true,
        },
      },
    },
  },
});

export async function softDeleteEntity(
  client: PrismaClient,
  actor: AuthUser,
  target: SoftDeleteTarget,
  now = new Date(),
): Promise<SoftDeleteResult> {
  const [result] = await softDeleteTargets(client, actor, [target], now);
  return result!;
}

export async function softDeleteGroup(
  client: PrismaClient,
  actor: AuthUser,
  input: {
    groupType: string;
    description?: string | null;
    targets: SoftDeleteTarget[];
  },
  now = new Date(),
): Promise<SoftDeleteResult[]> {
  if (input.targets.length < 2) {
    throw validationError("A deletion group requires at least two records.");
  }
  return softDeleteTargets(
    client,
    actor,
    input.targets,
    now,
    normalizeGroupText(input.groupType, "Group Type"),
    normalizeOptionalGroupText(input.description),
  );
}

export async function listDeletedItems(
  client: PrismaClient,
  actor: AuthUser,
  input: DeletedItemListInput = {},
  now = new Date(),
) {
  authorize(actor, "DELETED_ITEMS_VIEW");
  const page = Math.min(normalizePositiveInteger(input.page, 1), MAX_PAGE);
  const pageSize = Math.min(
    normalizePositiveInteger(input.pageSize, 20),
    MAX_PAGE_SIZE,
  );
  const search = input.search?.trim().slice(0, MAX_SEARCH_LENGTH);
  const recoveryState = input.recoveryState ?? "all";
  const where: Prisma.DeletionRecordWhereInput = {
    restoredAt: null,
    permanentlyDeletedAt: null,
    ...(input.entityType ? { entityType: input.entityType } : {}),
    ...(input.deletedById ? { deletedById: input.deletedById } : {}),
    ...(input.dateFrom || input.dateTo
      ? {
          deletedAt: {
            ...(input.dateFrom ? { gte: input.dateFrom } : {}),
            ...(input.dateTo ? { lte: input.dateTo } : {}),
          },
        }
      : {}),
    ...(recoveryState === "recoverable"
      ? { purgeAfter: { gt: now } }
      : recoveryState === "expired"
        ? { purgeAfter: { lte: now } }
        : {}),
    ...(search
      ? {
          OR: [
            { displayName: { contains: search, mode: "insensitive" } },
            { entityId: { contains: search, mode: "insensitive" } },
            { entityType: { contains: search, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const [records, total, entityTypes, deletedByOptions] = await Promise.all([
    client.deletionRecord.findMany({
      where,
      select: deletedItemSelect,
      orderBy: [{ deletedAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    client.deletionRecord.count({ where }),
    client.deletionRecord.findMany({
      where: { restoredAt: null, permanentlyDeletedAt: null },
      distinct: ["entityType"],
      select: { entityType: true },
      orderBy: { entityType: "asc" },
    }),
    client.user.findMany({
      where: {
        deletionRecordsDeleted: {
          some: { restoredAt: null, permanentlyDeletedAt: null },
        },
      },
      select: { id: true, name: true, email: true },
      orderBy: [{ name: "asc" }, { id: "asc" }],
    }),
  ]);

  const canRestore = actor.permissions.includes("DELETED_ITEMS_RESTORE");
  return {
    deletedItems: records.map((record) => {
      const recoveryMembers = record.deletionGroup?.records ?? [
        {
          entityType: record.entityType,
          purgeAfter: record.purgeAfter,
          restoredAt: null,
          permanentlyDeletedAt: null,
        },
      ];
      const groupRecoverable = recoveryMembers.every(
        (member) =>
          !member.restoredAt &&
          !member.permanentlyDeletedAt &&
          now < member.purgeAfter &&
          isSupportedEntityType(member.entityType),
      );
      const canRestoreEveryEntity = recoveryMembers.every(
        ({ entityType }) =>
          entityType !== "Discovery" ||
          actor.permissions.includes("DISCOVERY_RESTORE"),
      );
      return {
      id: record.id,
      entityType: record.entityType,
      entityId: record.entityId,
      entityLabel: record.displayName,
      deletedAt: record.deletedAt,
      purgeAfter: record.purgeAfter,
      recoverable: groupRecoverable,
      restoreAvailable:
        canRestore &&
        groupRecoverable &&
        canRestoreEveryEntity,
      deletedBy: record.deletedBy,
      group: record.deletionGroup
        ? {
            id: record.deletionGroup.id,
            groupType: record.deletionGroup.groupType,
            description: record.deletionGroup.description,
            memberCount: record.deletionGroup._count.records,
          }
        : null,
      };
    }),
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    },
    filterOptions: {
      entityTypes: entityTypes.map(({ entityType }) => entityType),
      deletedBy: deletedByOptions,
    },
    serverNow: now,
  };
}

export async function restoreDeletedItem(
  client: PrismaClient,
  actor: AuthUser,
  deletionRecordId: string,
  now = new Date(),
) {
  const immediateCallUndo = !actor.permissions.includes("DELETED_ITEMS_RESTORE");
  if (immediateCallUndo) authorizeCallDeletion(actor);
  else authorize(actor, "DELETED_ITEMS_RESTORE");
  return client.$transaction(
    async (transaction) => {
      const requested = await transaction.deletionRecord.findUnique({
        where: { id: deletionRecordId },
        select: deletionMemberSelect,
      });
      if (!requested) throw deletionRecordNotFoundError();
      if (immediateCallUndo) assertImmediateCallUndo(requested, actor.id, now);

      const initialMembers = requested.deletionGroupId
        ? await transaction.deletionRecord.findMany({
            where: { deletionGroupId: requested.deletionGroupId },
            select: deletionMemberSelect,
            orderBy: [{ entityType: "asc" }, { entityId: "asc" }],
          })
        : [requested];
      ensureSupportedMembers(initialMembers);
      authorizeRestoreEntities(actor, initialMembers);
      const initialEntities = await loadEntitiesForMembers(
        transaction,
        initialMembers,
      );
      await acquireLocks(transaction, initialEntities);

      const members = requested.deletionGroupId
        ? await transaction.deletionRecord.findMany({
            where: { deletionGroupId: requested.deletionGroupId },
            select: deletionMemberSelect,
            orderBy: [{ entityType: "asc" }, { entityId: "asc" }],
          })
        : [
            await transaction.deletionRecord.findUnique({
              where: { id: requested.id },
              select: deletionMemberSelect,
            }),
          ].filter((record): record is DeletionMember => Boolean(record));
      if (immediateCallUndo) {
        if (members.length !== 1) throw new AuthError("RESTORE_NOT_ALLOWED", "Undo is only available for this recording.", 403);
        assertImmediateCallUndo(members[0]!, actor.id, now);
        for (const permission of ["CONTACT_DELETE", "DISCOVERY_VIEW", "CONTACT_VIEW"]) {
          await assertActorStillAuthorized(transaction, actor.id, permission);
        }
      } else {
        await assertActorStillAuthorized(transaction, actor.id, "DELETED_ITEMS_RESTORE");
      }
      if (members.some(({ entityType }) => entityType === "Discovery")) {
        await assertActorStillAuthorized(
          transaction,
          actor.id,
          "DISCOVERY_RESTORE",
        );
      }
      const entities = await preflightRestore(
        transaction,
        members,
        now,
        Boolean(requested.deletionGroupId),
      );

      for (const entity of entities) {
        await restoreEntityRow(transaction, entity);
      }
      for (const member of members) {
        await transaction.deletionRecord.update({
          where: { id: member.id },
          data: { restoredAt: now, restoredById: actor.id },
          select: { id: true },
        });
      }

      if (requested.deletionGroupId) {
        const group = await transaction.deletionGroup.findUnique({
          where: { id: requested.deletionGroupId },
          select: { id: true, restoredAt: true },
        });
        if (!group || group.restoredAt) {
          throw new AuthError(
            "RESTORE_GROUP_CONFLICT",
            "The deletion group is no longer available for restoration.",
            409,
          );
        }
        await transaction.deletionGroup.update({
          where: { id: group.id },
          data: { restoredAt: now, restoredById: actor.id },
          select: { id: true },
        });
      }

      for (const entity of entities) {
        await createDeletionAudit(
          transaction,
          actor.id,
          restoreAuditAction(entity.entityType),
          entity,
          members.find(
            (member) =>
              member.entityType === entity.entityType &&
              member.entityId === entity.id,
          )!.id,
          requested.deletionGroupId,
        );
      }
      if (requested.deletionGroupId) {
        await transaction.auditLog.create({
          data: {
            actorId: actor.id,
            action: "DELETION_GROUP_RESTORED",
            entityType: "DeletionGroup",
            entityId: requested.deletionGroupId,
            entityLabel: `${members.length} recoverable records`,
            metadata: {
              source: "central-recoverable-deletion",
              memberCount: members.length,
              entityTypes: [...new Set(members.map(({ entityType }) => entityType))],
            },
          },
          select: { id: true },
        });
      }

      return {
        restored: members.map((member) => ({
          deletionRecordId: member.id,
          entityType: member.entityType,
          entityId: member.entityId,
        })),
        deletionGroupId: requested.deletionGroupId,
        restoredAt: now,
      };
    },
    transactionOptions,
  );
}

// Used when a user links the same pair again while its original link is still
// recoverable. The caller holds the relation/table locks inside its transaction.
export async function restoreCustomRelationValuePair(
  transaction: Prisma.TransactionClient,
  actor: AuthUser,
  entityId: string,
  now = new Date(),
) {
  authorize(actor, "DELETED_ITEMS_RESTORE");
  const member = await transaction.deletionRecord.findFirst({
    where: { entityType: "CustomRelationValue", entityId, restoredAt: null, permanentlyDeletedAt: null },
    select: deletionMemberSelect,
  });
  if (!member || member.deletionGroupId) {
    throw new AuthError("RESTORE_CONFLICT", "The old relation link cannot be restored separately.", 409);
  }
  const [entity] = await preflightRestore(transaction, [member], now, false);
  await restoreEntityRow(transaction, entity!);
  await transaction.deletionRecord.update({
    where: { id: member.id },
    data: { restoredAt: now, restoredById: actor.id },
    select: { id: true },
  });
  await createDeletionAudit(transaction, actor.id, restoreAuditAction("CustomRelationValue"), entity!, member.id, null);
}

export async function getPurgeDryRun(
  client: PrismaClient,
  now = new Date(),
) {
  const records = await client.deletionRecord.findMany({
    where: {
      restoredAt: null,
      permanentlyDeletedAt: null,
      purgeAfter: { lte: now },
    },
    select: {
      entityType: true,
      deletionGroupId: true,
    },
    orderBy: [{ entityType: "asc" }, { id: "asc" }],
  });
  const entityTypes = records.reduce<Record<string, number>>((counts, record) => {
    counts[record.entityType] = (counts[record.entityType] ?? 0) + 1;
    return counts;
  }, {});
  return {
    dryRun: true as const,
    eligibleCount: records.length,
    entityTypes,
    groupCount: new Set(
      records.flatMap(({ deletionGroupId }) =>
        deletionGroupId ? [deletionGroupId] : [],
      ),
    ).size,
    evaluatedAt: now,
  };
}

const deletionMemberSelect = Prisma.validator<Prisma.DeletionRecordSelect>()({
  id: true,
  entityType: true,
  entityId: true,
  displayName: true,
  deletionGroupId: true,
  deletedAt: true,
  deletedById: true,
  purgeAfter: true,
  restoredAt: true,
  permanentlyDeletedAt: true,
});

async function softDeleteTargets(
  client: PrismaClient,
  actor: AuthUser,
  targets: SoftDeleteTarget[],
  now: Date,
  groupType?: string,
  groupDescription?: string | null,
): Promise<SoftDeleteResult[]> {
  if (targets.length === 0) throw validationError("No records were selected.");
  for (const target of targets) {
    authorize(actor, deletePermission(target.entityType));
    if (target.entityType === "ContactCall") authorizeCallDeletion(actor);
  }
  const purgeAfter = recoveryDeadline(now);

  return client.$transaction(async (transaction) => {
    const initialEntities = await loadEntitiesForTargets(transaction, targets);
    await acquireLocks(transaction, initialEntities);
    for (const target of targets) {
      await assertActorStillAuthorized(
        transaction,
        actor.id,
        deletePermission(target.entityType),
      );
      if (target.entityType === "ContactCall") {
        await assertActorStillAuthorized(transaction, actor.id, "DISCOVERY_VIEW");
        await assertActorStillAuthorized(transaction, actor.id, "CONTACT_VIEW");
      }
    }
    const entities = await loadEntitiesForTargets(transaction, targets);
    await preflightDelete(transaction, targets, entities);

    const group =
      targets.length > 1
        ? await transaction.deletionGroup.create({
            data: {
              groupType: groupType!,
              description: groupDescription,
              createdById: actor.id,
            },
            select: { id: true },
          })
        : null;
    const results: SoftDeleteResult[] = [];
    for (const entity of entities) {
      await softDeleteEntityRow(transaction, entity, actor.id, now, purgeAfter);
      const deletionRecord = await transaction.deletionRecord.create({
        data: {
          entityType: entity.entityType,
          entityId: entity.id,
          displayName: entity.displayName,
          deletionGroupId: group?.id ?? null,
          deletedById: actor.id,
          deletedAt: now,
          purgeAfter,
          metadata: {
            source: "central-recoverable-deletion",
            discoveryId: entity.discoveryId,
          },
        },
        select: { id: true },
      });
      await createDeletionAudit(
        transaction,
        actor.id,
        deleteAuditAction(entity.entityType),
        entity,
        deletionRecord.id,
        group?.id ?? null,
      );
      results.push({
        deletionRecordId: deletionRecord.id,
        deletionGroupId: group?.id ?? null,
        entityType: entity.entityType,
        entityId: entity.id,
        displayName: entity.displayName,
        deletedAt: now,
        purgeAfter,
        undoUntil: new Date(now.getTime() + DELETE_UNDO_SECONDS * 1_000),
      });
    }
    return results;
  }, transactionOptions);
}

async function preflightDelete(
  transaction: Prisma.TransactionClient,
  targets: SoftDeleteTarget[],
  entities: LoadedEntity[],
) {
  const targetKeys = new Set(targets.map(targetKey));
  if (targetKeys.size !== targets.length) {
    throw validationError("Duplicate records cannot be deleted together.");
  }
  for (const entity of entities) {
    if (entity.deletedAt || entity.purgeAfter) {
      throw new AuthError(
        "ENTITY_ALREADY_DELETED",
        "The selected record is already in Deleted Items.",
        409,
      );
    }
    if (entity.entityType === "DiscoveryTask" || entity.entityType === "DiscoveryNote" || entity.entityType === "ContactCall") {
      const parentIncluded = targetKeys.has(`Discovery:${entity.discoveryId}`);
      if (!parentIncluded) {
        const parent = await transaction.discovery.findFirst({
          where: { id: entity.discoveryId, deletedAt: null },
          select: { id: true },
        });
        if (!parent) {
          throw new AuthError(
            "DISCOVERY_NOT_FOUND",
            "Discovery was not found.",
            404,
          );
        }
      }
    }
    if (entity.entityType === "CustomTable") {
      const [fields, records, outgoing, incoming] = await Promise.all([
        transaction.customField.findMany({ where: { tableId: entity.id, deletedAt: null }, select: { id: true } }),
        transaction.customRecord.findMany({ where: { tableId: entity.id, deletedAt: null }, select: { id: true } }),
        transaction.customRelation.findMany({ where: { sourceTableId: entity.id, deletedAt: null }, select: { id: true } }),
        transaction.customRelation.findMany({ where: { targetTableId: entity.id, deletedAt: null }, select: { id: true } }),
      ]);
      if (fields.some(({ id }) => !targetKeys.has(`CustomField:${id}`)) || records.some(({ id }) => !targetKeys.has(`CustomRecord:${id}`)) ||
        [...outgoing, ...incoming].some(({ id }) => !targetKeys.has(`CustomRelation:${id}`))) throw new AuthError("RESTORE_CONFLICT", "Delete active Custom Table children first.", 409);
    }
    if (entity.entityType === "CustomField" || entity.entityType === "CustomRecord") {
      const parentIncluded = targetKeys.has(`CustomTable:${entity.tableId}`);
      if (!parentIncluded && !(await transaction.customTable.findFirst({ where: { id: entity.tableId, deletedAt: null }, select: { id: true } }))) throw new AuthError("CUSTOM_TABLE_NOT_FOUND", "Parent Custom Table is unavailable.", 404);
      if (entity.entityType === "CustomRecord") {
        const links = await transaction.customRelationValue.findMany({ where: { deletedAt: null, OR: [{ sourceRecordId: entity.id }, { targetRecordId: entity.id }] }, select: { id: true } });
        if (links.some(({ id }) => !targetKeys.has(`CustomRelationValue:${id}`))) throw new AuthError("RESTORE_CONFLICT", "Delete active relation links before deleting this record.", 409);
      }
    }
    if (entity.entityType === "CustomRelation") {
      const activeValues = await transaction.customRelationValue.findMany({ where: { relationId: entity.id, deletedAt: null }, select: { id: true } });
      if (activeValues.some(({ id }) => !targetKeys.has(`CustomRelationValue:${id}`))) throw new AuthError("RESTORE_CONFLICT", "Delete active relation links before deleting this relation.", 409);
    }
    if (entity.entityType === "CustomRelationValue") {
      const relation = await transaction.customRelation.findFirst({ where: { id: entity.relationId, deletedAt: null }, select: { id: true } });
      if (!relation) throw new AuthError("CUSTOM_RELATION_NOT_FOUND", "Parent Custom Relation is unavailable.", 404);
    }
    const existingRecord = await transaction.deletionRecord.findFirst({
      where: {
        entityType: entity.entityType,
        entityId: entity.id,
        restoredAt: null,
        permanentlyDeletedAt: null,
      },
      select: { id: true },
    });
    if (existingRecord) {
      throw new AuthError(
        "ENTITY_ALREADY_DELETED",
        "The selected record is already in Deleted Items.",
        409,
      );
    }
  }
}

export async function preflightRestore(
  transaction: Prisma.TransactionClient,
  members: DeletionMember[],
  now: Date,
  grouped: boolean,
): Promise<LoadedEntity[]> {
  if (members.length === 0) throw deletionRecordNotFoundError();
  ensureSupportedMembers(members);
  const entities = await loadEntitiesForMembers(transaction, members);
  const restoringDiscoveryIds = new Set(
    entities
      .filter(({ entityType }) => entityType === "Discovery")
      .map(({ id }) => id),
  );
  const restoringCustomTables = new Set(entities.filter(({ entityType }) => entityType === "CustomTable").map(({ id }) => id));
  const restoringCustomRelations = new Set(entities.filter(({ entityType }) => entityType === "CustomRelation").map(({ id }) => id));
  const restoringCustomRecords = new Set(entities.filter(({ entityType }) => entityType === "CustomRecord").map(({ id }) => id));

  for (const member of members) {
    const errorCode = grouped ? "RESTORE_GROUP_CONFLICT" : "RESTORE_NOT_ALLOWED";
    if (member.restoredAt || member.permanentlyDeletedAt) {
      throw new AuthError(
        errorCode,
        grouped
          ? "The deletion group contains a record that is no longer restorable."
          : "This Deleted Item has already been restored or purged.",
        409,
      );
    }
    if (now >= member.purgeAfter) {
      throw new AuthError(
        "RECOVERY_WINDOW_EXPIRED",
        "The 30-day recovery window has expired.",
        409,
      );
    }
    const entity = entities.find(
      (candidate) =>
        candidate.entityType === member.entityType &&
        candidate.id === member.entityId,
    );
    if (!entity) {
      throw new AuthError(
        "DELETED_ENTITY_NOT_FOUND",
        "The deleted record no longer exists.",
        404,
      );
    }
    if (!entity.deletedAt || !entity.purgeAfter) {
      throw new AuthError(
        errorCode,
        grouped
          ? "The deletion group contains an independently restored record."
          : "The record is no longer deleted.",
        409,
      );
    }
    if (entity.purgeAfter.getTime() !== member.purgeAfter.getTime()) {
      throw new AuthError(
        grouped ? "RESTORE_GROUP_CONFLICT" : "RESTORE_CONFLICT",
        "Recovery metadata no longer matches the deleted record.",
        409,
      );
    }
    if (
      (entity.entityType === "DiscoveryTask" || entity.entityType === "DiscoveryNote" || entity.entityType === "ContactCall") &&
      !restoringDiscoveryIds.has(entity.discoveryId)
    ) {
      const parent = await transaction.discovery.findFirst({
        where: { id: entity.discoveryId, deletedAt: null },
        select: { id: true },
      });
      if (!parent) {
        throw new AuthError(
          grouped ? "RESTORE_GROUP_CONFLICT" : "RESTORE_CONFLICT",
          "The parent Discovery is not active, so this record cannot be restored.",
          409,
        );
      }
    }
    if (entity.entityType === "CustomField" || entity.entityType === "CustomRecord") {
      if (!restoringCustomTables.has(entity.tableId!) && !(await transaction.customTable.findFirst({ where: { id: entity.tableId, deletedAt: null }, select: { id: true } }))) throw new AuthError("RESTORE_CONFLICT", "Parent Custom Table is unavailable.", 409);
      if (entity.entityType === "CustomField") {
        const conflict = await transaction.customField.findFirst({ where: { tableId: entity.tableId, key: entity.fieldKey, id: { not: entity.id }, deletedAt: null }, select: { id: true } });
        if (conflict) throw new AuthError("RESTORE_CONFLICT", "Custom Field key is already in use.", 409);
      }
    }
    if (entity.entityType === "CustomRelation") {
      const relation = await transaction.customRelation.findUnique({ where: { id: entity.id }, select: { sourceTableId: true, targetTableId: true } });
      for (const tableId of [relation?.sourceTableId, relation?.targetTableId]) {
        if (!tableId || (!restoringCustomTables.has(tableId) && !(await transaction.customTable.findFirst({ where: { id: tableId, deletedAt: null, isActive: true }, select: { id: true } })))) throw new AuthError("RESTORE_CONFLICT", "Custom Relation table is unavailable.", 409);
      }
    }
    if (entity.entityType === "CustomRelationValue") {
      const relation = await transaction.customRelation.findUnique({ where: { id: entity.relationId }, select: { id: true, sourceTableId: true, targetTableId: true, relationType: true, deletedAt: true, isActive: true } });
      if (!relation || (!restoringCustomRelations.has(relation.id) && (relation.deletedAt || !relation.isActive))) throw new AuthError("RESTORE_CONFLICT", "Custom Relation is unavailable.", 409);
      for (const tableId of [relation.sourceTableId, relation.targetTableId]) {
        if (!restoringCustomTables.has(tableId) && !(await transaction.customTable.findFirst({ where: { id: tableId, deletedAt: null, isActive: true }, select: { id: true } }))) throw new AuthError("RESTORE_CONFLICT", "Custom Relation table is unavailable.", 409);
      }
      const source = await transaction.customRecord.findUnique({ where: { id: entity.sourceRecordId }, select: { id: true, tableId: true, deletedAt: true } });
      const target = await transaction.customRecord.findUnique({ where: { id: entity.targetRecordId }, select: { id: true, tableId: true, deletedAt: true } });
      if (!source || !target || source.tableId !== relation.sourceTableId || target.tableId !== relation.targetTableId ||
        (source.deletedAt && !restoringCustomRecords.has(source.id)) || (target.deletedAt && !restoringCustomRecords.has(target.id))) throw new AuthError("RESTORE_CONFLICT", "Custom Relation records are unavailable.", 409);
      const active = { relationId: relation.id, deletedAt: null };
      const exact = await transaction.customRelationValue.findFirst({ where: { ...active, sourceRecordId: source.id, targetRecordId: target.id, id: { not: entity.id } }, select: { id: true } });
      const sourceConflict = ["ONE_TO_ONE", "MANY_TO_ONE"].includes(relation.relationType) && await transaction.customRelationValue.findFirst({ where: { ...active, sourceRecordId: source.id, id: { not: entity.id } }, select: { id: true } });
      const targetConflict = ["ONE_TO_ONE", "ONE_TO_MANY"].includes(relation.relationType) && await transaction.customRelationValue.findFirst({ where: { ...active, targetRecordId: target.id, id: { not: entity.id } }, select: { id: true } });
      if (exact || sourceConflict || targetConflict) throw new AuthError("RESTORE_CONFLICT", "Custom Relation link conflicts with an active link.", 409);
    }
  }
  return entities;
}

async function loadEntitiesForTargets(
  transaction: Prisma.TransactionClient,
  targets: SoftDeleteTarget[],
) {
  return Promise.all(
    targets.map(async (target) => {
      const entity = await loadEntity(
        transaction,
        target.entityType,
        target.entityId,
      );
      if (
        (target.entityType === "DiscoveryTask" || target.entityType === "DiscoveryNote" || target.entityType === "ContactCall") &&
        target.discoveryId !== entity.discoveryId
      ) {
        throw entityNotFoundError(target.entityType);
      }
      if (target.tableId && target.tableId !== entity.tableId) throw entityNotFoundError(target.entityType);
      if (target.relationId && target.relationId !== entity.relationId) throw entityNotFoundError(target.entityType);
      return entity;
    }),
  );
}

async function loadEntitiesForMembers(
  transaction: Prisma.TransactionClient,
  members: DeletionMember[],
) {
  const loaded: LoadedEntity[] = [];
  for (const member of members) {
    if (!isSupportedEntityType(member.entityType)) continue;
    try {
      loaded.push(
        await loadEntity(transaction, member.entityType, member.entityId),
      );
    } catch (error) {
      if (error instanceof AuthError && error.status === 404) continue;
      throw error;
    }
  }
  return loaded;
}

async function loadEntity(
  transaction: Prisma.TransactionClient,
  entityType: SupportedDeletionEntityType,
  entityId: string,
): Promise<LoadedEntity> {
  if (entityType === "ContactCall") {
    const row = await transaction.contactCall.findUnique({ where: { id: entityId }, select: {
      id: true, discoveryId: true, calledAt: true, deletedAt: true, deletedById: true, purgeAfter: true, createdAt: true,
    } });
    if (!row) throw entityNotFoundError(entityType);
    return { entityType, id: row.id, discoveryId: row.discoveryId,
      displayName: `Call recording · ${row.calledAt.toLocaleString("en-GB", { timeZone: "Asia/Kathmandu" })} · Nepal`,
      deletedAt: row.deletedAt, deletedById: row.deletedById, purgeAfter: row.purgeAfter, updatedAt: row.createdAt };
  }
  if (entityType === "Discovery") {
    const row = await transaction.discovery.findUnique({
      where: { id: entityId },
      select: {
        id: true,
        propertyName: true,
        name: true,
        finalpointFid: true,
        deletedAt: true,
        deletedById: true,
        purgeAfter: true,
        updatedAt: true,
      },
    });
    if (!row) throw entityNotFoundError(entityType);
    return {
      entityType,
      id: row.id,
      discoveryId: row.id,
      displayName: row.propertyName || row.name || row.finalpointFid || row.id,
      deletedAt: row.deletedAt,
      deletedById: row.deletedById,
      purgeAfter: row.purgeAfter,
      updatedAt: row.updatedAt,
    };
  }
  if (entityType === "DiscoveryTask") {
    const row = await transaction.discoveryTask.findUnique({
      where: { id: entityId },
      select: {
        id: true,
        discoveryId: true,
        title: true,
        deletedAt: true,
        deletedById: true,
        purgeAfter: true,
        updatedAt: true,
      },
    });
    if (!row) throw entityNotFoundError(entityType);
    return {
      entityType,
      id: row.id,
      discoveryId: row.discoveryId,
      displayName: row.title,
      deletedAt: row.deletedAt,
      deletedById: row.deletedById,
      purgeAfter: row.purgeAfter,
      updatedAt: row.updatedAt,
    };
  }
  if (entityType === "CustomTable") {
    const row = await transaction.customTable.findUnique({ where: { id: entityId }, select: { id: true, name: true, deletedAt: true, deletedById: true, purgeAfter: true, updatedAt: true } });
    if (!row) throw entityNotFoundError(entityType);
    return { entityType, id: row.id, discoveryId: row.id, tableId: row.id, displayName: row.name, deletedAt: row.deletedAt, deletedById: row.deletedById, purgeAfter: row.purgeAfter, updatedAt: row.updatedAt };
  }
  if (entityType === "CustomField") {
    const row = await transaction.customField.findUnique({ where: { id: entityId }, select: { id: true, tableId: true, key: true, label: true, deletedAt: true, deletedById: true, purgeAfter: true, updatedAt: true } });
    if (!row) throw entityNotFoundError(entityType);
    return { entityType, id: row.id, discoveryId: row.tableId, tableId: row.tableId, fieldKey: row.key, displayName: row.label, deletedAt: row.deletedAt, deletedById: row.deletedById, purgeAfter: row.purgeAfter, updatedAt: row.updatedAt };
  }
  if (entityType === "CustomRecord") {
    const row = await transaction.customRecord.findUnique({ where: { id: entityId }, select: { id: true, tableId: true, deletedAt: true, deletedById: true, purgeAfter: true, updatedAt: true } });
    if (!row) throw entityNotFoundError(entityType);
    return { entityType, id: row.id, discoveryId: row.tableId, tableId: row.tableId, displayName: `Custom Record ${row.id.slice(0, 8)}`, deletedAt: row.deletedAt, deletedById: row.deletedById, purgeAfter: row.purgeAfter, updatedAt: row.updatedAt };
  }
  if (entityType === "CustomRelation") {
    const row = await transaction.customRelation.findUnique({ where: { id: entityId }, select: { id: true, sourceTableId: true, name: true, deletedAt: true, deletedById: true, purgeAfter: true, updatedAt: true } });
    if (!row) throw entityNotFoundError(entityType);
    return { entityType, id: row.id, discoveryId: row.sourceTableId, tableId: row.sourceTableId, relationId: row.id, displayName: row.name, deletedAt: row.deletedAt, deletedById: row.deletedById, purgeAfter: row.purgeAfter, updatedAt: row.updatedAt };
  }
  if (entityType === "CustomRelationValue") {
    const row = await transaction.customRelationValue.findUnique({ where: { id: entityId }, select: { id: true, relationId: true, sourceRecordId: true, targetRecordId: true, deletedAt: true, deletedById: true, purgeAfter: true, updatedAt: true } });
    if (!row) throw entityNotFoundError(entityType);
    return { entityType, id: row.id, discoveryId: row.relationId, relationId: row.relationId, sourceRecordId: row.sourceRecordId, targetRecordId: row.targetRecordId, displayName: `Relation Link ${row.id.slice(0, 8)}`, deletedAt: row.deletedAt, deletedById: row.deletedById, purgeAfter: row.purgeAfter, updatedAt: row.updatedAt };
  }
  const row = await transaction.discoveryNote.findUnique({
    where: { id: entityId },
    select: {
      id: true,
      discoveryId: true,
      noteType: true,
      deletedAt: true,
      deletedById: true,
      purgeAfter: true,
      updatedAt: true,
    },
  });
  if (!row) throw entityNotFoundError(entityType);
  return {
    entityType,
    id: row.id,
    discoveryId: row.discoveryId,
    displayName: row.noteType || "Internal Note",
    deletedAt: row.deletedAt,
    deletedById: row.deletedById,
    purgeAfter: row.purgeAfter,
    updatedAt: row.updatedAt,
  };
}

async function acquireLocks(
  transaction: Prisma.TransactionClient,
  entities: LoadedEntity[],
) {
  const discoveryIds = [...new Set(entities.filter(({ entityType }) => ["Discovery", "DiscoveryTask", "DiscoveryNote", "ContactCall"].includes(entityType)).map(({ discoveryId }) => discoveryId))].sort();
  for (const discoveryId of discoveryIds) {
    await acquireDiscoveryLifecycleLock(transaction, discoveryId);
  }
  const children = entities
    .filter(
      (entity): entity is LoadedEntity & {
        entityType: "DiscoveryTask" | "DiscoveryNote";
      } => entity.entityType === "DiscoveryTask" || entity.entityType === "DiscoveryNote",
    )
    .sort((left, right) =>
      `${left.entityType}:${left.id}`.localeCompare(`${right.entityType}:${right.id}`),
    );
  for (const child of children) {
    await acquireRecoverableEntityLock(
      transaction,
      child.entityType,
      child.id,
    );
  }
  const scopes = [
    ...[...new Set(entities.flatMap((entity) => entity.tableId ? [`table:${entity.tableId}`] : []))].sort(),
    ...[...new Set(entities.flatMap((entity) => entity.relationId ? [`relation:${entity.relationId}`] : []))].sort(),
  ];
  for (const scope of scopes) await acquireCustomScopeLock(transaction, scope);
}

async function softDeleteEntityRow(
  transaction: Prisma.TransactionClient,
  entity: LoadedEntity,
  actorId: string,
  deletedAt: Date,
  purgeAfter: Date,
) {
  if (entity.entityType === "ContactCall") {
    await transaction.contactCall.update({ where: { id: entity.id }, data: { deletedAt, deletedById: actorId, purgeAfter }, select: { id: true } });
    // Invalidate in-flight results even if this recording is immediately restored.
    // An already-sent external request cannot be recalled; it must not save a draft.
    await transaction.contactCallTranscription.updateMany({ where: { callId: entity.id, status: "PROCESSING" },
      data: { status: "FAILED", errorCode: "RECORDING_DELETED", finishedAt: deletedAt } });
    await transaction.contactCallExtractionRequest.updateMany({ where: { transcript: { callId: entity.id }, status: "PROCESSING" },
      data: { status: "FAILED", errorCode: "RECORDING_DELETED", finishedAt: deletedAt } });
    return;
  }
  const data = {
    deletedAt,
    deletedById: actorId,
    purgeAfter,
    updatedAt: entity.updatedAt,
  };
  if (entity.entityType === "Discovery") {
    await transaction.discovery.update({ where: { id: entity.id }, data, select: { id: true } });
    await transaction.contactCallExtractionRequest.updateMany({ where: { transcript: { call: { discoveryId: entity.id } }, status: "PROCESSING" },
      data: { status: "FAILED", errorCode: "RECORDING_DELETED", finishedAt: deletedAt } });
  } else if (entity.entityType === "DiscoveryTask") {
    await transaction.discoveryTask.update({ where: { id: entity.id }, data, select: { id: true } });
  } else if (entity.entityType === "DiscoveryNote") {
    await transaction.discoveryNote.update({ where: { id: entity.id }, data, select: { id: true } });
  } else if (entity.entityType === "CustomTable") {
    await transaction.customTable.update({ where: { id: entity.id }, data, select: { id: true } });
  } else if (entity.entityType === "CustomField") {
    await transaction.customField.update({ where: { id: entity.id }, data, select: { id: true } });
  } else if (entity.entityType === "CustomRecord") {
    await transaction.customRecord.update({ where: { id: entity.id }, data, select: { id: true } });
  } else if (entity.entityType === "CustomRelation") {
    await transaction.customRelation.update({ where: { id: entity.id }, data, select: { id: true } });
  } else {
    await transaction.customRelationValue.update({ where: { id: entity.id }, data, select: { id: true } });
  }
}

async function restoreEntityRow(
  transaction: Prisma.TransactionClient,
  entity: LoadedEntity,
) {
  if (entity.entityType === "ContactCall") {
    await transaction.contactCall.update({ where: { id: entity.id }, data: { deletedAt: null, deletedById: null, purgeAfter: null }, select: { id: true } });
    return;
  }
  const data = {
    deletedAt: null,
    deletedById: null,
    purgeAfter: null,
    updatedAt: entity.updatedAt,
  };
  if (entity.entityType === "Discovery") {
    await transaction.discovery.update({ where: { id: entity.id }, data, select: { id: true } });
  } else if (entity.entityType === "DiscoveryTask") {
    await transaction.discoveryTask.update({ where: { id: entity.id }, data, select: { id: true } });
  } else if (entity.entityType === "DiscoveryNote") {
    await transaction.discoveryNote.update({ where: { id: entity.id }, data, select: { id: true } });
  } else if (entity.entityType === "CustomTable") {
    await transaction.customTable.update({ where: { id: entity.id }, data, select: { id: true } });
  } else if (entity.entityType === "CustomField") {
    await transaction.customField.update({ where: { id: entity.id }, data, select: { id: true } });
  } else if (entity.entityType === "CustomRecord") {
    await transaction.customRecord.update({ where: { id: entity.id }, data, select: { id: true } });
  } else if (entity.entityType === "CustomRelation") {
    await transaction.customRelation.update({ where: { id: entity.id }, data, select: { id: true } });
  } else {
    await transaction.customRelationValue.update({ where: { id: entity.id }, data, select: { id: true } });
  }
}

async function createDeletionAudit(
  transaction: Prisma.TransactionClient,
  actorId: string,
  action: string,
  entity: LoadedEntity,
  deletionRecordId: string,
  deletionGroupId: string | null,
) {
  await transaction.auditLog.create({
    data: {
      actorId,
      action,
      entityType: entity.entityType,
      entityId: entity.id,
      entityLabel: entity.displayName,
      metadata: {
        source: "central-recoverable-deletion",
        discoveryId: entity.discoveryId,
        deletionRecordId,
        deletionGroupId,
      },
    },
    select: { id: true },
  });
}

function authorizeRestoreEntities(actor: AuthUser, members: DeletionMember[]) {
  if (members.some(({ entityType }) => entityType === "Discovery")) {
    authorize(actor, "DISCOVERY_RESTORE");
  }
}

function ensureSupportedMembers(members: DeletionMember[]) {
  if (members.some(({ entityType }) => !isSupportedEntityType(entityType))) {
    throw new AuthError(
      "RESTORE_NOT_ALLOWED",
      "This deletion contains an entity type that is not supported for recovery.",
      409,
    );
  }
}

function isSupportedEntityType(value: string): value is SupportedDeletionEntityType {
  return (SUPPORTED_DELETION_ENTITY_TYPES as readonly string[]).includes(value);
}

function deletePermission(entityType: SupportedDeletionEntityType) {
  const permissions: Record<SupportedDeletionEntityType, string> = {
    Discovery: "DISCOVERY_DELETE",
    DiscoveryTask: "TASK_DELETE",
    DiscoveryNote: "DISCOVERY_INTERNAL_NOTE_DELETE",
    ContactCall: "CONTACT_DELETE",
    CustomTable: "CUSTOM_TABLE_DELETE",
    CustomField: "CUSTOM_FIELD_DELETE",
    CustomRecord: "CUSTOM_RECORD_DELETE",
    CustomRelation: "CUSTOM_RELATION_DELETE",
    CustomRelationValue: "CUSTOM_RELATION_DELETE",
  };
  return permissions[entityType];
}

function deleteAuditAction(entityType: SupportedDeletionEntityType) {
  const actions: Record<SupportedDeletionEntityType, string> = {
    Discovery: "DISCOVERY_DELETED", DiscoveryTask: "DISCOVERY_TASK_DELETED", DiscoveryNote: "DISCOVERY_NOTE_DELETED",
    ContactCall: "CONTACT_CALL_DELETED",
    CustomTable: "CUSTOM_TABLE_DELETED", CustomField: "CUSTOM_FIELD_DELETED", CustomRecord: "CUSTOM_RECORD_DELETED",
    CustomRelation: "CUSTOM_RELATION_DELETED", CustomRelationValue: "CUSTOM_RELATION_VALUE_DELETED",
  };
  return actions[entityType];
}

function restoreAuditAction(entityType: SupportedDeletionEntityType) {
  const actions: Record<SupportedDeletionEntityType, string> = {
    Discovery: "DISCOVERY_RESTORED", DiscoveryTask: "DISCOVERY_TASK_RESTORED", DiscoveryNote: "DISCOVERY_NOTE_RESTORED",
    ContactCall: "CONTACT_CALL_RESTORED",
    CustomTable: "CUSTOM_TABLE_RESTORED", CustomField: "CUSTOM_FIELD_RESTORED", CustomRecord: "CUSTOM_RECORD_RESTORED",
    CustomRelation: "CUSTOM_RELATION_RESTORED", CustomRelationValue: "CUSTOM_RELATION_VALUE_RESTORED",
  };
  return actions[entityType];
}

function entityNotFoundError(entityType: SupportedDeletionEntityType) {
  if (entityType === "ContactCall") return new AuthError("CONTACT_CALL_NOT_FOUND", "Call recording was not found.", 404);
  if (entityType === "Discovery") {
    return new AuthError("DISCOVERY_NOT_FOUND", "Discovery was not found.", 404);
  }
  if (entityType === "DiscoveryTask") {
    return new AuthError("TASK_NOT_FOUND", "Discovery Task was not found.", 404);
  }
  if (entityType === "CustomTable") return new AuthError("CUSTOM_TABLE_NOT_FOUND", "Custom Table was not found.", 404);
  if (entityType === "CustomField") return new AuthError("CUSTOM_FIELD_NOT_FOUND", "Custom Field was not found.", 404);
  if (entityType === "CustomRecord") return new AuthError("CUSTOM_RECORD_NOT_FOUND", "Custom Record was not found.", 404);
  if (entityType === "CustomRelation" || entityType === "CustomRelationValue") return new AuthError("CUSTOM_RELATION_NOT_FOUND", "Custom Relation was not found.", 404);
  return new AuthError(
    "DISCOVERY_NOTE_NOT_FOUND",
    "Internal Note was not found.",
    404,
  );
}

function deletionRecordNotFoundError() {
  return new AuthError(
    "DELETION_RECORD_NOT_FOUND",
    "Deleted Item was not found.",
    404,
  );
}

function targetKey(target: SoftDeleteTarget) {
  return `${target.entityType}:${target.entityId}`;
}

export function recoveryDeadline(deletedAt: Date) {
  return new Date(
    deletedAt.getTime() + DELETE_RECOVERY_DAYS * 24 * 60 * 60 * 1_000,
  );
}

function normalizePositiveInteger(value: number | undefined, fallback: number) {
  return Number.isInteger(value) && (value ?? 0) > 0 ? value! : fallback;
}

function normalizeGroupText(value: string, label: string) {
  const normalized = value.trim();
  if (!normalized || normalized.length > 200) {
    throw validationError(`${label} is required and must be 200 characters or fewer.`);
  }
  return normalized;
}

function normalizeOptionalGroupText(value: string | null | undefined) {
  const normalized = value?.trim() ?? "";
  if (normalized.length > 2_000) {
    throw validationError("Group description must be 2000 characters or fewer.");
  }
  return normalized || null;
}

function validationError(message: string) {
  return new AuthError("VALIDATION_ERROR", message, 400);
}

function authorize(actor: AuthUser, permission: string) {
  assertPasswordChangeState(actor);
  assertPermission(actor, permission);
}

function authorizeCallDeletion(actor: AuthUser) {
  for (const permission of ["DISCOVERY_VIEW", "CONTACT_VIEW", "CONTACT_DELETE"]) authorize(actor, permission);
}

function assertImmediateCallUndo(member: DeletionMember, actorId: string, now: Date) {
  if (member.entityType !== "ContactCall" || member.deletionGroupId || member.deletedById !== actorId ||
    now < member.deletedAt || now.getTime() >= member.deletedAt.getTime() + DELETE_UNDO_SECONDS * 1_000) {
    throw new AuthError("NOT_AUTHORIZED", "Recording Undo is available to its deleter for 10 seconds. Later recovery requires Deleted Items restore permission.", 403);
  }
}

async function assertActorStillAuthorized(
  transaction: Prisma.TransactionClient,
  actorId: string,
  permission: string,
) {
  const record = await transaction.user.findUnique({
    where: { id: actorId },
    select: authUserSelect,
  });
  if (!record?.isActive) {
    throw new AuthError("NOT_AUTHENTICATED", "Authentication is required.", 401);
  }
  authorize(toAuthUser(record), permission);
}

const transactionOptions = {
  isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
  maxWait: 5_000,
  timeout: 20_000,
} as const;
