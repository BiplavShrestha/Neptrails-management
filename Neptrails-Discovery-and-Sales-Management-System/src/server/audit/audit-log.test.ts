import assert from "node:assert/strict";
import test from "node:test";

import { Prisma, type PrismaClient } from "@prisma/client";

import * as auditRoute from "@/app/api/audit/route";
import { AuthError } from "@/server/auth/errors";
import type { AuthUser } from "@/server/auth/types";

import { listAuditLogs, sanitizeAuditJson } from "./audit-log";

const ACTOR_ID = "00000000-0000-4000-8000-000000000510";
const ENTITY_ID = "00000000-0000-4000-8000-000000000511";
const FROM = new Date("2026-10-01T00:00:00.000Z");
const TO = new Date("2026-10-06T23:59:59.999Z");

function actor(permissions = ["AUDIT_VIEW"]): AuthUser {
  return {
    id: ACTOR_ID,
    name: "Audit Reader",
    email: "audit@example.com",
    phone: null,
    isActive: true,
    mustChangePassword: false,
    roles: [],
    permissions,
  };
}

class FakeAuditDatabase {
  lastListArguments: Record<string, unknown> | undefined;
  lastCountArguments: Record<string, unknown> | undefined;
  lastActorArguments: Record<string, unknown> | undefined;
  readonly client: PrismaClient;

  constructor() {
    const auditRows = [
      {
        id: "audit-2",
        action: "DISCOVERY_UPDATED",
        entityType: "Discovery",
        entityId: ENTITY_ID,
        entityLabel: "Himalayan Stay",
        actor: { id: ACTOR_ID, name: "Audit Reader", email: "audit@example.com" },
        oldValue: { status: "DISCOVERED", PasswordHash: "historical-leak" },
        newValue: { status: "VERIFIED", nested: [{ session_TOKEN: "leak" }] },
        metadata: { source: "test", database_url: "postgres://secret" },
        createdAt: new Date("2026-10-06T10:00:00.000Z"),
      },
      {
        id: "audit-1",
        action: "USER_CREATED",
        entityType: "User",
        entityId: ACTOR_ID,
        entityLabel: "Audit Reader",
        actor: null,
        oldValue: null,
        newValue: { active: true },
        metadata: null,
        createdAt: new Date("2026-10-05T10:00:00.000Z"),
      },
    ];
    this.client = {
      auditLog: {
        findMany: async (arguments_: Record<string, unknown>) => {
          const distinct = arguments_.distinct as string[] | undefined;
          if (distinct?.includes("action")) {
            return [{ action: "DISCOVERY_UPDATED" }, { action: "USER_CREATED" }];
          }
          if (distinct?.includes("entityType")) {
            return [{ entityType: "Discovery" }, { entityType: "User" }];
          }
          this.lastListArguments = structuredClone(arguments_);
          return structuredClone(auditRows);
        },
        count: async (arguments_: Record<string, unknown>) => {
          this.lastCountArguments = structuredClone(arguments_);
          return 42;
        },
      },
      user: {
        findMany: async (arguments_: Record<string, unknown>) => {
          this.lastActorArguments = structuredClone(arguments_);
          return [
            { id: ACTOR_ID, name: "Audit Reader", email: "audit@example.com" },
          ];
        },
      },
    } as unknown as PrismaClient;
  }
}

test("Audit listing requires the independent AUDIT_VIEW permission", async () => {
  const database = new FakeAuditDatabase();
  await assert.rejects(
    listAuditLogs(database.client, actor([])),
    (error: unknown) =>
      error instanceof AuthError && error.code === "NOT_AUTHORIZED",
  );
});

test("Audit listing applies pagination, stable ordering, whitelisted filters, date range, and safe search", async () => {
  const database = new FakeAuditDatabase();
  const result = await listAuditLogs(database.client, actor(), {
    page: 2,
    pageSize: 20,
    search: "  Himalayan  ",
    action: "DISCOVERY_UPDATED",
    entityType: "Discovery",
    actorId: ACTOR_ID,
    entityId: ENTITY_ID,
    dateFrom: FROM,
    dateTo: TO,
    sortBy: "action",
    sortOrder: "asc",
  });

  assert.equal(database.lastListArguments!.skip, 20);
  assert.equal(database.lastListArguments!.take, 20);
  assert.deepEqual(database.lastListArguments!.orderBy, [
    { action: "asc" },
    { createdAt: "desc" },
    { id: "desc" },
  ]);
  assert.deepEqual(database.lastListArguments!.where, {
    action: "DISCOVERY_UPDATED",
    entityType: "Discovery",
    actorId: ACTOR_ID,
    entityId: ENTITY_ID,
    createdAt: { gte: FROM, lte: TO },
    OR: [
      { action: { contains: "Himalayan", mode: "insensitive" } },
      { entityLabel: { contains: "Himalayan", mode: "insensitive" } },
      { entityId: { contains: "Himalayan", mode: "insensitive" } },
    ],
  });
  assert.deepEqual(database.lastCountArguments!.where, database.lastListArguments!.where);
  assert.deepEqual(result.pagination, {
    page: 2,
    pageSize: 20,
    total: 42,
    totalPages: 3,
  });
});

test("Audit response projects only safe actor fields and retains sanitized old/new/metadata detail", async () => {
  const database = new FakeAuditDatabase();
  const result = await listAuditLogs(database.client, actor());
  const entry = result.auditLogs[0]!;

  assert.deepEqual(entry.actor, {
    id: ACTOR_ID,
    name: "Audit Reader",
    email: "audit@example.com",
  });
  assert.deepEqual(Object.keys(entry.actor!).sort(), ["email", "id", "name"]);
  assert.deepEqual(entry.oldValue, {
    status: "DISCOVERED",
    PasswordHash: "[REDACTED]",
  });
  assert.deepEqual(entry.newValue, {
    status: "VERIFIED",
    nested: [{ session_TOKEN: "[REDACTED]" }],
  });
  assert.deepEqual(entry.metadata, {
    source: "test",
    database_url: "[REDACTED]",
  });
  assert.deepEqual(database.lastActorArguments, {
    where: { auditLogs: { some: {} } },
    select: { id: true, name: true, email: true },
    orderBy: [{ name: "asc" }, { id: "asc" }],
  });
});

test("recursive Audit redaction handles mixed case, nested objects, and objects inside arrays", () => {
  const source = {
    password: "one",
    CurrentPassword: "two",
    new_password: "three",
    temporaryPassword: "four",
    confirmPassword: "five",
    TOKEN: "six",
    tokenHash: "seven",
    sessionToken: "eight",
    Secret: "nine",
    DATABASE_URL: "ten",
    apiKey: "eleven",
    Access_Key: "twelve",
    secretKey: "thirteen",
    safe: {
      label: "visible",
      nestedPasswordHash: "fourteen",
      list: [{ myApiKEY: "fifteen", result: "visible" }],
    },
  } satisfies Prisma.JsonObject;
  const original = structuredClone(source);
  const sanitized = sanitizeAuditJson(source);
  const serialized = JSON.stringify(sanitized);

  for (const secret of [
    "one", "two", "three", "four", "five", "six", "seven", "eight",
    "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen",
  ]) {
    assert.equal(serialized.includes(`\"${secret}\"`), false);
  }
  assert.equal(serialized.includes("[REDACTED]"), true);
  assert.equal(serialized.includes("visible"), true);
  assert.deepEqual(source, original);
});

test("Audit serialization explicitly marks large strings, arrays, objects, and deep values as truncated", () => {
  const largeObject = Object.fromEntries(
    Array.from({ length: 105 }, (_, index) => [`field${index}`, index]),
  ) as Prisma.JsonObject;
  let deep: Prisma.JsonValue = "hidden";
  for (let depth = 0; depth < 9; depth += 1) {
    deep = { nested: deep };
  }
  const value = sanitizeAuditJson({
    long: "x".repeat(2_050),
    array: Array.from({ length: 105 }, (_, index) => index),
    object: largeObject,
    deep,
    ["key".repeat(100)]: "visible",
    budget: Array.from({ length: 100 }, () => "v".repeat(2_000)),
  });
  const serialized = JSON.stringify(value);

  assert.match(serialized, /TRUNCATED: 50 characters omitted/);
  assert.match(serialized, /TRUNCATED: 5 additional items/);
  assert.match(serialized, /__auditViewerTruncated__/);
  assert.match(serialized, /maximum display depth reached/);
  assert.match(serialized, /TRUNCATED KEY/);
  assert.match(serialized, /audit display limit reached/);
});

test("Audit route exposes GET only and no mutation handlers", () => {
  assert.equal(typeof auditRoute.GET, "function");
  assert.equal("POST" in auditRoute, false);
  assert.equal("PATCH" in auditRoute, false);
  assert.equal("PUT" in auditRoute, false);
  assert.equal("DELETE" in auditRoute, false);
});
