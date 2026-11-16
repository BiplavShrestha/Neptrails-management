import { CustomRelationType, Prisma, type PrismaClient } from "@prisma/client";

import { assertPasswordChangeState, assertPermission } from "@/server/auth/current-user";
import { AuthError } from "@/server/auth/errors";
import { authUserSelect, toAuthUser } from "@/server/auth/permissions";
import type { AuthUser } from "@/server/auth/types";
import { acquireCustomScopeLock } from "@/server/deletion/lifecycle-lock";
import { restoreCustomRelationValuePair } from "@/server/deletion/recoverable-deletion";

import { dataError, FIELD_TYPES, normalizeKey, parseCsvFieldValue, validateCustomRecord, validateFieldConfiguration, validateFieldValue, type FieldDefinition } from "./validation";

const pageSize = 25;
const transactionOptions = { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 5_000, timeout: 20_000 };

function authorize(actor: AuthUser, permission: string) {
  assertPasswordChangeState(actor);
  assertPermission(actor, permission);
}

async function recheck(tx: Prisma.TransactionClient, actor: AuthUser, permission: string) {
  const record = await tx.user.findUnique({ where: { id: actor.id }, select: authUserSelect });
  if (!record?.isActive) throw new AuthError("NOT_AUTHENTICATED", "Authentication is required.", 401);
  authorize(toAuthUser(record), permission);
}

export async function lockCustomScope(tx: Prisma.TransactionClient, scope: string) {
  await acquireCustomScopeLock(tx, scope);
}

function pagination(page: number, total: number) {
  return { page, pageSize, total, totalPages: Math.ceil(total / pageSize) };
}

function safePage(value: number) {
  return Number.isInteger(value) && value >= 1 ? Math.min(value, 100_000) : 1;
}

async function activeTable(client: PrismaClient | Prisma.TransactionClient, id: string) {
  const table = await client.customTable.findFirst({ where: { id, deletedAt: null, isActive: true }, select: { id: true, name: true, slug: true, description: true, isActive: true, createdAt: true, updatedAt: true } });
  if (!table) throw new AuthError("CUSTOM_TABLE_NOT_FOUND", "Custom Table was not found.", 404);
  return table;
}

export async function listCustomTables(client: PrismaClient, actor: AuthUser, input: { page?: number; search?: string } = {}) {
  authorize(actor, "CUSTOM_TABLE_VIEW");
  const page = safePage(input.page ?? 1);
  const search = input.search?.trim().slice(0, 200);
  const where: Prisma.CustomTableWhereInput = { deletedAt: null, ...(search ? { name: { contains: search, mode: "insensitive" } } : {}) };
  const [tables, total] = await Promise.all([
    client.customTable.findMany({ where, select: { id: true, name: true, slug: true, description: true, isActive: true, createdAt: true, updatedAt: true }, orderBy: [{ name: "asc" }, { id: "asc" }], skip: (page - 1) * pageSize, take: pageSize }),
    client.customTable.count({ where }),
  ]);
  return { tables, pagination: pagination(page, total) };
}

export async function getCustomTable(client: PrismaClient, actor: AuthUser, id: string) {
  authorize(actor, "CUSTOM_TABLE_VIEW");
  const table = await client.customTable.findFirst({ where: { id, deletedAt: null }, select: { id: true, name: true, slug: true, description: true, isActive: true, createdAt: true, updatedAt: true } });
  if (!table) throw new AuthError("CUSTOM_TABLE_NOT_FOUND", "Custom Table was not found.", 404);
  return table;
}

export async function createCustomTable(client: PrismaClient, actor: AuthUser, input: { name: string; slug: string; description?: string | null }) {
  authorize(actor, "CUSTOM_TABLE_CREATE");
  const name = input.name.trim();
  const slug = normalizeKey(input.slug, "Table key");
  if (!name || name.length > 200 || (input.description?.length ?? 0) > 10_000) throw dataError("Invalid Custom Table details.");
  try {
    return await client.$transaction(async (tx) => {
      await recheck(tx, actor, "CUSTOM_TABLE_CREATE");
      const table = await tx.customTable.create({ data: { name, slug, description: input.description?.trim() || null, createdById: actor.id }, select: { id: true, name: true, slug: true, description: true, isActive: true } });
      await audit(tx, actor, "CUSTOM_TABLE_CREATED", "CustomTable", table.id, name, { slug });
      return table;
    }, transactionOptions);
  } catch (error) {
    if (isUniqueError(error)) throw new AuthError("CUSTOM_TABLE_KEY_EXISTS", "Custom Table key is already reserved.", 409);
    throw error;
  }
}

export async function updateCustomTable(client: PrismaClient, actor: AuthUser, id: string, input: { name?: string; description?: string | null; isActive?: boolean }) {
  authorize(actor, "CUSTOM_TABLE_EDIT");
  const name = input.name?.trim();
  if (name !== undefined && (!name || name.length > 200)) throw dataError("Invalid Custom Table name.");
  if ((input.description?.length ?? 0) > 10_000) throw dataError("Description is too long.");
  return client.$transaction(async (tx) => {
    await recheck(tx, actor, "CUSTOM_TABLE_EDIT");
    const existing = await tx.customTable.findFirst({ where: { id, deletedAt: null }, select: { id: true, name: true } });
    if (!existing) throw new AuthError("CUSTOM_TABLE_NOT_FOUND", "Custom Table was not found.", 404);
    const table = await tx.customTable.update({ where: { id }, data: { ...(name !== undefined ? { name } : {}), ...(input.description !== undefined ? { description: input.description?.trim() || null } : {}), ...(input.isActive !== undefined ? { isActive: input.isActive } : {}), updatedById: actor.id }, select: { id: true, name: true, slug: true, description: true, isActive: true } });
    await audit(tx, actor, "CUSTOM_TABLE_UPDATED", "CustomTable", id, table.name, { changedKeys: Object.keys(input), previousName: existing.name });
    return table;
  }, transactionOptions);
}

export async function listCustomFields(client: PrismaClient, actor: AuthUser, tableId: string) {
  authorize(actor, "CUSTOM_FIELD_VIEW");
  await activeTable(client, tableId);
  return client.customField.findMany({ where: { tableId, deletedAt: null }, select: { id: true, key: true, label: true, description: true, fieldType: true, isRequired: true, isUnique: true, isSearchable: true, isFilterable: true, isVisible: true, sortOrder: true, defaultValue: true, configuration: true }, orderBy: [{ sortOrder: "asc" }, { key: "asc" }] });
}

type FieldInput = { key: string; label: string; fieldType: string; description?: string | null; isRequired?: boolean; isUnique?: boolean; isSearchable?: boolean; isFilterable?: boolean; isVisible?: boolean; sortOrder?: number; defaultValue?: unknown; configuration?: unknown };

export async function createCustomField(client: PrismaClient, actor: AuthUser, tableId: string, input: FieldInput) {
  authorize(actor, "CUSTOM_FIELD_CREATE");
  const key = normalizeKey(input.key, "Field key");
  const label = input.label.trim();
  if (!label || label.length > 200 || (input.description?.length ?? 0) > 10_000 || !FIELD_TYPES.includes(input.fieldType as (typeof FIELD_TYPES)[number])) throw dataError("Invalid Custom Field details.");
  const configuration = validateFieldConfiguration(input.fieldType, input.configuration);
  const defaultValue = input.defaultValue ?? null;
  if (defaultValue !== null) validateFieldValue({ label, fieldType: input.fieldType, configuration }, defaultValue);
  if (input.isRequired && defaultValue === null) { /* Required values are supplied on each record create. */ }
  try {
    return await client.$transaction(async (tx) => {
      await lockCustomScope(tx, `table:${tableId}`);
      await recheck(tx, actor, "CUSTOM_FIELD_CREATE");
      await activeTable(tx, tableId);
      const field = await tx.customField.create({ data: { tableId, key, label, fieldType: input.fieldType, description: input.description?.trim() || null, isRequired: input.isRequired ?? false, isUnique: input.isUnique ?? false, isSearchable: input.isSearchable ?? false, isFilterable: input.isFilterable ?? false, isVisible: input.isVisible ?? true, sortOrder: input.sortOrder ?? 0, defaultValue: defaultValue === null ? Prisma.JsonNull : defaultValue as Prisma.InputJsonValue, configuration: configuration as Prisma.InputJsonValue, createdById: actor.id }, select: { id: true, key: true, label: true, fieldType: true, isRequired: true, isUnique: true, configuration: true } });
      await audit(tx, actor, "CUSTOM_FIELD_CREATED", "CustomField", field.id, label, { tableId, key, fieldType: input.fieldType });
      return field;
    }, transactionOptions);
  } catch (error) {
    if (isUniqueError(error)) throw new AuthError("CUSTOM_FIELD_KEY_EXISTS", "This field key is reserved, including while a deleted field is recoverable.", 409);
    throw error;
  }
}

export async function updateCustomField(client: PrismaClient, actor: AuthUser, tableId: string, fieldId: string, input: { label?: string; description?: string | null; isRequired?: boolean; isSearchable?: boolean; isFilterable?: boolean; isVisible?: boolean; sortOrder?: number; configuration?: unknown; defaultValue?: unknown }) {
  authorize(actor, "CUSTOM_FIELD_EDIT");
  return client.$transaction(async (tx) => {
    await lockCustomScope(tx, `table:${tableId}`);
    await recheck(tx, actor, "CUSTOM_FIELD_EDIT");
    await activeTable(tx, tableId);
    const existing = await tx.customField.findFirst({ where: { id: fieldId, tableId, deletedAt: null } });
    if (!existing) throw new AuthError("CUSTOM_FIELD_NOT_FOUND", "Custom Field was not found.", 404);
    const label = input.label?.trim() ?? existing.label;
    if (!label || label.length > 200 || (input.description?.length ?? 0) > 10_000) throw dataError("Invalid Custom Field details.");
    const configuration = input.configuration === undefined ? existing.configuration : validateFieldConfiguration(existing.fieldType, input.configuration);
    const effectiveDefault = input.defaultValue === undefined ? existing.defaultValue : input.defaultValue;
    if (effectiveDefault !== null && effectiveDefault !== undefined) validateFieldValue({ label, fieldType: existing.fieldType, configuration }, effectiveDefault);
    const field = await tx.customField.update({ where: { id: fieldId }, data: { ...(input.label !== undefined ? { label } : {}), ...(input.description !== undefined ? { description: input.description?.trim() || null } : {}), ...(input.isRequired !== undefined ? { isRequired: input.isRequired } : {}), ...(input.isSearchable !== undefined ? { isSearchable: input.isSearchable } : {}), ...(input.isFilterable !== undefined ? { isFilterable: input.isFilterable } : {}), ...(input.isVisible !== undefined ? { isVisible: input.isVisible } : {}), ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}), ...(input.configuration !== undefined ? { configuration: configuration as Prisma.InputJsonValue } : {}), ...(input.defaultValue !== undefined ? { defaultValue: input.defaultValue === null ? Prisma.JsonNull : input.defaultValue as Prisma.InputJsonValue } : {}), updatedById: actor.id }, select: { id: true, key: true, label: true, fieldType: true, isRequired: true, isUnique: true, configuration: true } });
    await audit(tx, actor, "CUSTOM_FIELD_UPDATED", "CustomField", fieldId, label, { tableId, changedKeys: Object.keys(input) });
    return field;
  }, transactionOptions);
}

async function activeFields(client: PrismaClient | Prisma.TransactionClient, tableId: string): Promise<FieldDefinition[]> {
  return client.customField.findMany({ where: { tableId, deletedAt: null }, select: { key: true, label: true, fieldType: true, isRequired: true, isUnique: true, defaultValue: true, configuration: true, deletedAt: true } });
}

async function enforceUnique(tx: Prisma.TransactionClient, tableId: string, fields: FieldDefinition[], data: Record<string, unknown>, excludedId?: string, changedKeys?: string[]) {
  for (const field of fields) {
    if (changedKeys && !changedKeys.includes(field.key)) continue;
    const value = data[field.key];
    if (!field.isUnique || value === null || value === undefined) continue;
    const collision = await tx.customRecord.findFirst({ where: { tableId, deletedAt: null, ...(excludedId ? { id: { not: excludedId } } : {}), data: { path: [field.key], equals: value as Prisma.InputJsonValue } }, select: { id: true } });
    if (collision) throw new AuthError("INVALID_CUSTOM_RECORD", `${field.label} must be unique in this Custom Table.`, 409);
  }
}

export async function listCustomRecords(client: PrismaClient, actor: AuthUser, tableId: string, input: { page?: number; search?: string; filterKey?: string; filterValue?: string } = {}) {
  authorize(actor, "CUSTOM_RECORD_VIEW");
  await activeTable(client, tableId);
  const page = safePage(input.page ?? 1);
  const search = input.search?.trim().slice(0, 200);
  const searchable = search ? await client.customField.findMany({ where: { tableId, deletedAt: null, isSearchable: true, fieldType: { in: ["TEXT", "LONG_TEXT", "EMAIL", "PHONE", "URL"] } }, select: { key: true }, take: 30 }) : [];
  if ((input.filterKey === undefined) !== (input.filterValue === undefined)) throw dataError("Filter Field and value are both required.");
  const filterField = input.filterKey ? await client.customField.findFirst({ where: { tableId, key: input.filterKey, deletedAt: null, isFilterable: true }, select: { key: true, label: true, fieldType: true, configuration: true } }) : null;
  if (input.filterKey && !filterField) throw dataError("This Custom Field cannot be filtered.");
  const filter = filterField ? validateFieldValue(filterField, parseCsvFieldValue({ ...filterField, isRequired: false, isUnique: false, defaultValue: null, deletedAt: null }, input.filterValue!)) : null;
  const where: Prisma.CustomRecordWhereInput = { tableId, deletedAt: null, ...(search ? { OR: searchable.map(({ key }) => ({ data: { path: [key], string_contains: search } })) } : {}), ...(filterField ? { data: { path: [filterField.key], equals: filter as Prisma.InputJsonValue } } : {}) };
  const [records, total] = await Promise.all([
    client.customRecord.findMany({ where, select: { id: true, data: true, createdAt: true, updatedAt: true }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * pageSize, take: pageSize }),
    client.customRecord.count({ where }),
  ]);
  return { records, pagination: pagination(page, total) };
}

export async function getCustomRecord(client: PrismaClient, actor: AuthUser, tableId: string, id: string) {
  authorize(actor, "CUSTOM_RECORD_VIEW");
  await activeTable(client, tableId);
  const record = await client.customRecord.findFirst({ where: { id, tableId, deletedAt: null }, select: { id: true, data: true, createdAt: true, updatedAt: true } });
  if (!record) throw new AuthError("CUSTOM_RECORD_NOT_FOUND", "Custom Record was not found.", 404);
  return record;
}

export async function createCustomRecord(client: PrismaClient, actor: AuthUser, tableId: string, submitted: unknown) {
  authorize(actor, "CUSTOM_RECORD_CREATE");
  return client.$transaction(async (tx) => {
    await lockCustomScope(tx, `table:${tableId}`);
    await recheck(tx, actor, "CUSTOM_RECORD_CREATE");
    await activeTable(tx, tableId);
    const fields = await activeFields(tx, tableId);
    const data = validateCustomRecord(fields, submitted, "create");
    await enforceUnique(tx, tableId, fields, data);
    const record = await tx.customRecord.create({ data: { tableId, data: data as Prisma.InputJsonValue, createdById: actor.id }, select: { id: true, data: true, createdAt: true, updatedAt: true } });
    await audit(tx, actor, "CUSTOM_RECORD_CREATED", "CustomRecord", record.id, null, { tableId, fieldKeys: Object.keys(data).slice(0, 100) });
    return record;
  }, transactionOptions);
}

export async function updateCustomRecord(client: PrismaClient, actor: AuthUser, tableId: string, recordId: string, submitted: unknown) {
  authorize(actor, "CUSTOM_RECORD_EDIT");
  return client.$transaction(async (tx) => {
    await lockCustomScope(tx, `table:${tableId}`);
    await recheck(tx, actor, "CUSTOM_RECORD_EDIT");
    await activeTable(tx, tableId);
    const existing = await tx.customRecord.findFirst({ where: { id: recordId, tableId, deletedAt: null }, select: { id: true, data: true } });
    if (!existing) throw new AuthError("CUSTOM_RECORD_NOT_FOUND", "Custom Record was not found.", 404);
    const fields = await activeFields(tx, tableId);
    const data = validateCustomRecord(fields, submitted, "edit", existing.data);
    await enforceUnique(tx, tableId, fields, data, recordId, Object.keys(submitted as object));
    const record = await tx.customRecord.update({ where: { id: recordId }, data: { data: data as Prisma.InputJsonValue, updatedById: actor.id }, select: { id: true, data: true, createdAt: true, updatedAt: true } });
    await audit(tx, actor, "CUSTOM_RECORD_UPDATED", "CustomRecord", record.id, null, { tableId, changedKeys: Object.keys(submitted as object).slice(0, 100) });
    return record;
  }, transactionOptions);
}

export async function listCustomRelations(client: PrismaClient, actor: AuthUser, tableId: string) {
  authorize(actor, "CUSTOM_RELATION_VIEW");
  await activeTable(client, tableId);
  return client.customRelation.findMany({ where: { deletedAt: null, OR: [{ sourceTableId: tableId }, { targetTableId: tableId }] }, select: { id: true, name: true, sourceTableId: true, targetTableId: true, relationType: true, isActive: true, sourceLabel: true, targetLabel: true, description: true }, orderBy: [{ name: "asc" }, { id: "asc" }] });
}

export async function createCustomRelation(client: PrismaClient, actor: AuthUser, input: { name: string; sourceTableId: string; targetTableId: string; relationType: CustomRelationType; description?: string | null }) {
  authorize(actor, "CUSTOM_RELATION_CREATE");
  const name = input.name.trim();
  if (!name || name.length > 200 || !Object.values(CustomRelationType).includes(input.relationType) || (input.description?.length ?? 0) > 10_000) throw dataError("Invalid Custom Relation details.");
  return client.$transaction(async (tx) => {
    await lockCustomScope(tx, `relation-tables:${[input.sourceTableId, input.targetTableId].sort().join(":")}`);
    await recheck(tx, actor, "CUSTOM_RELATION_CREATE");
    await activeTable(tx, input.sourceTableId);
    await activeTable(tx, input.targetTableId);
    const relation = await tx.customRelation.create({ data: { name, sourceTableId: input.sourceTableId, targetTableId: input.targetTableId, relationType: input.relationType, description: input.description?.trim() || null, createdById: actor.id }, select: { id: true, name: true, sourceTableId: true, targetTableId: true, relationType: true, isActive: true } });
    await audit(tx, actor, "CUSTOM_RELATION_CREATED", "CustomRelation", relation.id, name, { sourceTableId: input.sourceTableId, targetTableId: input.targetTableId, relationType: input.relationType });
    return relation;
  }, transactionOptions);
}

export async function updateCustomRelation(client: PrismaClient, actor: AuthUser, tableId: string, id: string, input: { name?: string; description?: string | null; isActive?: boolean }) {
  authorize(actor, "CUSTOM_RELATION_EDIT");
  return client.$transaction(async (tx) => {
    await lockCustomScope(tx, `relation:${id}`);
    await recheck(tx, actor, "CUSTOM_RELATION_EDIT");
    const existing = await tx.customRelation.findFirst({ where: { id, deletedAt: null, OR: [{ sourceTableId: tableId }, { targetTableId: tableId }] }, select: { id: true, name: true } });
    if (!existing) throw new AuthError("CUSTOM_RELATION_NOT_FOUND", "Custom Relation was not found.", 404);
    const name = input.name?.trim() ?? existing.name;
    if (!name || name.length > 200 || (input.description?.length ?? 0) > 10_000) throw dataError("Invalid Custom Relation details.");
    const relation = await tx.customRelation.update({ where: { id }, data: { ...(input.name !== undefined ? { name } : {}), ...(input.description !== undefined ? { description: input.description?.trim() || null } : {}), ...(input.isActive !== undefined ? { isActive: input.isActive } : {}), updatedById: actor.id }, select: { id: true, name: true, sourceTableId: true, targetTableId: true, relationType: true, isActive: true } });
    await audit(tx, actor, "CUSTOM_RELATION_UPDATED", "CustomRelation", id, name, { changedKeys: Object.keys(input) });
    return relation;
  }, transactionOptions);
}

export async function listCustomRelationValues(client: PrismaClient, actor: AuthUser, tableId: string, relationId: string, pageInput = 1) {
  authorize(actor, "CUSTOM_RELATION_VIEW");
  const relation = await client.customRelation.findFirst({ where: { id: relationId, deletedAt: null }, select: { id: true, sourceTableId: true, targetTableId: true } });
  if (!relation) throw new AuthError("CUSTOM_RELATION_NOT_FOUND", "Custom Relation was not found.", 404);
  if (relation.sourceTableId !== tableId && relation.targetTableId !== tableId) throw new AuthError("CUSTOM_RELATION_NOT_FOUND", "Custom Relation was not found.", 404);
  const page = safePage(pageInput);
  const where: Prisma.CustomRelationValueWhereInput = { relationId, deletedAt: null, sourceRecord: { deletedAt: null }, targetRecord: { deletedAt: null } };
  const [values, total] = await Promise.all([
    client.customRelationValue.findMany({ where, select: { id: true, sourceRecordId: true, targetRecordId: true, createdAt: true }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * pageSize, take: pageSize }),
    client.customRelationValue.count({ where }),
  ]);
  return { values, pagination: pagination(page, total) };
}

export async function createCustomRelationValue(client: PrismaClient, actor: AuthUser, tableId: string, relationId: string, sourceRecordId: string, targetRecordId: string) {
  authorize(actor, "CUSTOM_RELATION_CREATE");
  try { return await client.$transaction(async (tx) => {
    const relationScope = await tx.customRelation.findUnique({ where: { id: relationId }, select: { sourceTableId: true, targetTableId: true } });
    if (!relationScope) throw new AuthError("CUSTOM_RELATION_NOT_FOUND", "Custom Relation was not found.", 404);
    if (relationScope.sourceTableId !== tableId && relationScope.targetTableId !== tableId) throw new AuthError("CUSTOM_RELATION_NOT_FOUND", "Custom Relation was not found.", 404);
    for (const tableId of [...new Set([relationScope.sourceTableId, relationScope.targetTableId])].sort()) await lockCustomScope(tx, `table:${tableId}`);
    await lockCustomScope(tx, `relation:${relationId}`);
    await recheck(tx, actor, "CUSTOM_RELATION_CREATE");
    const relation = await tx.customRelation.findFirst({ where: { id: relationId, deletedAt: null, isActive: true }, select: { id: true, sourceTableId: true, targetTableId: true, relationType: true, sourceTable: { select: { deletedAt: true, isActive: true } }, targetTable: { select: { deletedAt: true, isActive: true } } } });
    if (!relation || relation.sourceTable.deletedAt || relation.targetTable.deletedAt || !relation.sourceTable.isActive || !relation.targetTable.isActive) throw new AuthError("CUSTOM_RELATION_NOT_FOUND", "Custom Relation was not found.", 404);
    const [source, target] = await Promise.all([
      tx.customRecord.findFirst({ where: { id: sourceRecordId, tableId: relation.sourceTableId, deletedAt: null }, select: { id: true } }),
      tx.customRecord.findFirst({ where: { id: targetRecordId, tableId: relation.targetTableId, deletedAt: null }, select: { id: true } }),
    ]);
    if (!source || !target) throw new AuthError("CUSTOM_RECORD_NOT_FOUND", "Relation records must exist in the configured tables.", 404);
    const exact = await tx.customRelationValue.findUnique({ where: { relationId_sourceRecordId_targetRecordId: { relationId, sourceRecordId, targetRecordId } }, select: { id: true, deletedAt: true, purgeAfter: true } });
    if (exact && !exact.deletedAt) throw new AuthError("CUSTOM_RELATION_VALUE_EXISTS", "This relation link already exists.", 409);
    const active = { relationId, deletedAt: null };
    if (relation.relationType === "ONE_TO_ONE" || relation.relationType === "MANY_TO_ONE") {
      if (await tx.customRelationValue.findFirst({ where: { ...active, sourceRecordId }, select: { id: true } })) throw new AuthError("CUSTOM_RELATION_VALUE_EXISTS", "Source record already has a link in this relation.", 409);
    }
    if (relation.relationType === "ONE_TO_ONE" || relation.relationType === "ONE_TO_MANY") {
      if (await tx.customRelationValue.findFirst({ where: { ...active, targetRecordId }, select: { id: true } })) throw new AuthError("CUSTOM_RELATION_VALUE_EXISTS", "Target record already has a link in this relation.", 409);
    }
    if (exact) {
      await recheck(tx, actor, "DELETED_ITEMS_RESTORE");
      await restoreCustomRelationValuePair(tx, actor, exact.id);
      return { id: exact.id, sourceRecordId, targetRecordId, restored: true };
    }
    const value = await tx.customRelationValue.create({ data: { relationId, sourceRecordId, targetRecordId, createdById: actor.id }, select: { id: true, sourceRecordId: true, targetRecordId: true } });
    await audit(tx, actor, "CUSTOM_RELATION_VALUE_CREATED", "CustomRelationValue", value.id, null, { relationId, sourceRecordId, targetRecordId });
    return { ...value, restored: false };
  }, transactionOptions); } catch (error) {
    if (isUniqueError(error)) throw new AuthError("CUSTOM_RELATION_VALUE_EXISTS", "This relation link already exists.", 409);
    throw error;
  }
}

export async function audit(tx: Prisma.TransactionClient, actor: AuthUser, action: string, entityType: string, entityId: string, entityLabel: string | null, metadata: Record<string, unknown>) {
  await tx.auditLog.create({ data: { actorId: actor.id, action, entityType, entityId, entityLabel, metadata: metadata as Prisma.InputJsonValue }, select: { id: true } });
}

function isUniqueError(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}
