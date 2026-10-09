import { Prisma, type PrismaClient } from "@prisma/client";

import {
  assertPasswordChangeState,
  assertPermission,
} from "@/server/auth/current-user";
import type { AuthUser } from "@/server/auth/types";

const MAX_PAGE = 100_000;
const MAX_PAGE_SIZE = 100;
const MAX_SEARCH_LENGTH = 500;
const MAX_JSON_DEPTH = 8;
const MAX_ARRAY_ITEMS = 100;
const MAX_OBJECT_KEYS = 100;
const MAX_STRING_LENGTH = 2_000;
const MAX_JSON_NODES = 2_000;
const MAX_JSON_CHARACTERS = 50_000;
const MAX_KEY_LENGTH = 200;
const DISPLAY_LIMIT_MARKER = "[TRUNCATED: audit display limit reached]";

const SENSITIVE_KEY_CONCEPTS = [
  "password",
  "passwordhash",
  "currentpassword",
  "newpassword",
  "temporarypassword",
  "confirmpassword",
  "token",
  "tokenhash",
  "sessiontoken",
  "secret",
  "databaseurl",
  "apikey",
  "accesskey",
  "secretkey",
] as const;

const auditLogSelect = Prisma.validator<Prisma.AuditLogSelect>()({
  id: true,
  action: true,
  entityType: true,
  entityId: true,
  entityLabel: true,
  actor: { select: { id: true, name: true, email: true } },
  oldValue: true,
  newValue: true,
  metadata: true,
  createdAt: true,
});

type AuditLogRecord = Prisma.AuditLogGetPayload<{
  select: typeof auditLogSelect;
}>;

export type AuditSortBy = "createdAt" | "action" | "entityType";
export type AuditSortOrder = "asc" | "desc";

export type AuditListInput = {
  page?: number;
  pageSize?: number;
  search?: string;
  action?: string;
  entityType?: string;
  actorId?: string;
  entityId?: string;
  dateFrom?: Date;
  dateTo?: Date;
  sortBy?: AuditSortBy;
  sortOrder?: AuditSortOrder;
};

export type SafeAuditJson =
  | null
  | boolean
  | number
  | string
  | SafeAuditJson[]
  | { [key: string]: SafeAuditJson };

export type SafeAuditLog = Omit<
  AuditLogRecord,
  "oldValue" | "newValue" | "metadata"
> & {
  oldValue: SafeAuditJson;
  newValue: SafeAuditJson;
  metadata: SafeAuditJson;
};

export type AuditListResult = {
  auditLogs: SafeAuditLog[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
  filterOptions: {
    actions: string[];
    entityTypes: string[];
    actors: { id: string; name: string; email: string }[];
  };
};

export async function listAuditLogs(
  client: PrismaClient,
  actor: AuthUser,
  input: AuditListInput = {},
): Promise<AuditListResult> {
  authorize(actor);

  const page = Math.min(normalizePositiveInteger(input.page, 1), MAX_PAGE);
  const pageSize = Math.min(
    normalizePositiveInteger(input.pageSize, 20),
    MAX_PAGE_SIZE,
  );
  const search = input.search?.trim().slice(0, MAX_SEARCH_LENGTH);
  const where: Prisma.AuditLogWhereInput = {
    ...(input.action ? { action: input.action } : {}),
    ...(input.entityType ? { entityType: input.entityType } : {}),
    ...(input.actorId ? { actorId: input.actorId } : {}),
    ...(input.entityId ? { entityId: input.entityId } : {}),
    ...(input.dateFrom || input.dateTo
      ? {
          createdAt: {
            ...(input.dateFrom ? { gte: input.dateFrom } : {}),
            ...(input.dateTo ? { lte: input.dateTo } : {}),
          },
        }
      : {}),
    ...(search
      ? {
          OR: [
            { action: { contains: search, mode: "insensitive" } },
            { entityLabel: { contains: search, mode: "insensitive" } },
            { entityId: { contains: search, mode: "insensitive" } },
          ],
        }
      : {}),
  };
  const orderBy = getAuditOrderBy(
    input.sortBy ?? "createdAt",
    input.sortOrder ?? "desc",
  );

  const [records, total, actionRows, entityTypeRows, actors] =
    await Promise.all([
      client.auditLog.findMany({
        where,
        select: auditLogSelect,
        orderBy,
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      client.auditLog.count({ where }),
      client.auditLog.findMany({
        distinct: ["action"],
        select: { action: true },
        orderBy: { action: "asc" },
      }),
      client.auditLog.findMany({
        distinct: ["entityType"],
        select: { entityType: true },
        orderBy: { entityType: "asc" },
      }),
      client.user.findMany({
        where: { auditLogs: { some: {} } },
        select: { id: true, name: true, email: true },
        orderBy: [{ name: "asc" }, { id: "asc" }],
      }),
    ]);

  return {
    auditLogs: records.map(toSafeAuditLog),
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    },
    filterOptions: {
      actions: actionRows.map(({ action }) => action),
      entityTypes: entityTypeRows.map(({ entityType }) => entityType),
      actors,
    },
  };
}

export function sanitizeAuditJson(
  value: Prisma.JsonValue | null,
): SafeAuditJson {
  const state = { nodes: 0, characters: 0 };
  return sanitizeJsonValue(value, 0, state);
}

function toSafeAuditLog(record: AuditLogRecord): SafeAuditLog {
  return {
    ...record,
    oldValue: sanitizeAuditJson(record.oldValue),
    newValue: sanitizeAuditJson(record.newValue),
    metadata: sanitizeAuditJson(record.metadata),
  };
}

function sanitizeJsonValue(
  value: Prisma.JsonValue | undefined,
  depth: number,
  state: { nodes: number; characters: number },
): SafeAuditJson {
  state.nodes += 1;
  if (
    state.nodes > MAX_JSON_NODES ||
    state.characters >= MAX_JSON_CHARACTERS
  ) {
    return DISPLAY_LIMIT_MARKER;
  }

  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value === "boolean" || typeof value === "number") {
    state.characters += String(value).length;
    return value;
  }
  if (typeof value === "string") {
    const displayed =
      value.length <= MAX_STRING_LENGTH
        ? value
        : `${value.slice(0, MAX_STRING_LENGTH)}… [TRUNCATED: ${value.length - MAX_STRING_LENGTH} characters omitted]`;
    if (state.characters + displayed.length > MAX_JSON_CHARACTERS) {
      state.characters = MAX_JSON_CHARACTERS;
      return DISPLAY_LIMIT_MARKER;
    }
    state.characters += displayed.length;
    return displayed;
  }
  if (depth >= MAX_JSON_DEPTH) {
    return "[TRUNCATED: maximum display depth reached]";
  }
  if (Array.isArray(value)) {
    const items = value
      .slice(0, MAX_ARRAY_ITEMS)
      .map((item) => sanitizeJsonValue(item, depth + 1, state));
    if (value.length > MAX_ARRAY_ITEMS) {
      items.push(
        `[TRUNCATED: ${value.length - MAX_ARRAY_ITEMS} additional items]`,
      );
    }
    return items;
  }

  const entries = Object.entries(value);
  const visibleEntries = entries
    .slice(0, MAX_OBJECT_KEYS)
    .map(([key, item], index) => {
      const displayKey = sanitizeAuditKey(key, index);
      state.characters += displayKey.length;
      return [
        displayKey,
        isSensitiveAuditKey(key)
          ? "[REDACTED]"
          : sanitizeJsonValue(item, depth + 1, state),
      ] as const;
    });
  if (entries.length > MAX_OBJECT_KEYS) {
    visibleEntries.push([
      "__auditViewerTruncated__",
      `${entries.length - MAX_OBJECT_KEYS} additional keys`,
    ]);
  }
  return Object.fromEntries(visibleEntries);
}

function sanitizeAuditKey(key: string, index: number) {
  if (key.length <= MAX_KEY_LENGTH) return key;
  const omitted = key.length - MAX_KEY_LENGTH;
  return `${key.slice(0, MAX_KEY_LENGTH)}… [TRUNCATED KEY: ${omitted} characters omitted; field ${index + 1}]`;
}

function isSensitiveAuditKey(key: string) {
  const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, "");
  return SENSITIVE_KEY_CONCEPTS.some((concept) => normalized.includes(concept));
}

function getAuditOrderBy(
  sortBy: AuditSortBy,
  sortOrder: AuditSortOrder,
): Prisma.AuditLogOrderByWithRelationInput[] {
  const primary: Prisma.AuditLogOrderByWithRelationInput = {
    [sortBy]: sortOrder,
  };
  return sortBy === "createdAt"
    ? [primary, { id: sortOrder }]
    : [primary, { createdAt: "desc" }, { id: "desc" }];
}

function normalizePositiveInteger(value: number | undefined, fallback: number) {
  return Number.isInteger(value) && (value ?? 0) > 0 ? value! : fallback;
}

function authorize(actor: AuthUser) {
  assertPasswordChangeState(actor);
  assertPermission(actor, "AUDIT_VIEW");
}
