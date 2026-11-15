import assert from "node:assert/strict";
import test from "node:test";

import type { PrismaClient } from "@prisma/client";

import { POST as createTypeRoute } from "@/app/api/discovery-trail-routes/route";
import { PATCH as updateTypeRoute } from "@/app/api/discovery-trail-routes/[id]/route";
import { POST as disableTypeRoute } from "@/app/api/discovery-trail-routes/[id]/disable/route";
import { POST as enableTypeRoute } from "@/app/api/discovery-trail-routes/[id]/enable/route";
import {
  createDiscoveryTrailRouteRequestSchema,
  discoveryTrailRouteListQuerySchema,
  updateDiscoveryTrailRouteRequestSchema,
} from "@/app/api/discovery-trail-routes/request";
import { AuthError } from "@/server/auth/errors";
import type { AuthUser } from "@/server/auth/types";

import {
  createDiscoveryTrailRoute,
  disableDiscoveryTrailRoute,
  enableDiscoveryTrailRoute,
  getDiscoveryTrailRoute,
  listDiscoveryTrailRoutes,
  normalizeDiscoveryTrailRouteSlug,
  updateDiscoveryTrailRoute,
  type CreateDiscoveryTrailRouteInput,
  type UpdateDiscoveryTrailRouteInput,
} from "./discovery-trail-route-management";

const NOW = new Date("2026-10-06T06:00:00.000Z");
const TYPE_PERMISSIONS = [
  "AREA_VIEW",
  "AREA_CREATE",
  "AREA_EDIT",
  "AREA_DISABLE",
] as const;
const SEEDED_TYPE_NAMES = [
  "Hotel",
  "Homestay",
  "Lodge",
  "Resort",
  "Campground",
  "Campsite",
  "Restaurant",
  "Tour Operator",
  "Other",
] as const;

type FakeDiscoveryTrailRoute = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
};

type FakeTypeWhere = {
  isActive?: boolean;
  name?: { contains: string; mode?: string };
};

type FindManyArguments = {
  where: FakeTypeWhere;
  orderBy:
    | Record<string, "asc" | "desc">
    | Array<Record<string, "asc" | "desc">>;
  skip: number;
  take: number;
};

type CreateArguments = {
  data: {
    name: string;
    slug: string;
    description: string | null;
    isActive: boolean;
  };
};

type UpdateArguments = {
  where: { id: string };
  data: Partial<
    Pick<FakeDiscoveryTrailRoute, "name" | "slug" | "description" | "isActive">
  >;
};

type FakeState = {
  types: FakeDiscoveryTrailRoute[];
  auditLogs: Array<Record<string, unknown>>;
};

class FakeDiscoveryTrailRouteDatabase {
  types: FakeDiscoveryTrailRoute[] = SEEDED_TYPE_NAMES.map((name, index) =>
    makeType({
      id: `seeded-type-${index + 1}`,
      name,
      slug: name.toLocaleLowerCase().replace(/\s+/g, "-"),
      createdAt: new Date(NOW.getTime() - (index + 1) * 60_000),
      updatedAt: new Date(NOW.getTime() - (index + 1) * 60_000),
    }),
  );
  auditLogs: Array<Record<string, unknown>> = [];
  actorPermissions: string[] = [...TYPE_PERMISSIONS];
  events: string[] = [];
  transactionCount = 0;
  transactionOptions: Record<string, unknown> | undefined;
  lastFindManyArguments: FindManyArguments | undefined;
  failAudit = false;
  forceUniqueConflict = false;

  readonly client: PrismaClient;

  constructor() {
    const transaction = {
      user: {
        findUnique: async (arguments_: { where: { id: string } }) => {
          this.events.push("find-actor");
          return arguments_.where.id === "actor-1" ? this.actorRecord() : null;
        },
      },
      discoveryTrailRoute: {
        findMany: async (arguments_: FindManyArguments) => {
          this.events.push("find-types");
          this.lastFindManyArguments = structuredClone(arguments_);
          const filtered = this.filterTypes(arguments_.where);
          const sorted = this.sortTypes(filtered, arguments_.orderBy);
          return structuredClone(
            sorted.slice(
              arguments_.skip,
              arguments_.skip + arguments_.take,
            ),
          );
        },
        count: async (arguments_: { where: FakeTypeWhere }) => {
          this.events.push("count-types");
          return this.filterTypes(arguments_.where).length;
        },
        findUnique: async (arguments_: {
          where: { id?: string; slug?: string };
        }) => {
          this.events.push("find-type");
          const type = this.types.find(
            (candidate) =>
              (arguments_.where.id !== undefined &&
                candidate.id === arguments_.where.id) ||
              (arguments_.where.slug !== undefined &&
                candidate.slug === arguments_.where.slug),
          );
          return type ? structuredClone(type) : null;
        },
        create: async (arguments_: CreateArguments) => {
          this.events.push("create-type");
          if (
            this.forceUniqueConflict ||
            this.types.some(
              (candidate) => candidate.slug === arguments_.data.slug,
            )
          ) {
            throw { code: "P2002" };
          }

          const type = makeType({
            ...arguments_.data,
            id: `type-${this.types.length + 1}`,
            createdAt: NOW,
            updatedAt: NOW,
          });
          this.types.push(type);
          return structuredClone(type);
        },
        update: async (arguments_: UpdateArguments) => {
          this.events.push("update-type");
          const type = this.types.find(
            (candidate) => candidate.id === arguments_.where.id,
          );
          if (!type) throw new Error("Fake Trail Route not found.");
          if (
            this.forceUniqueConflict ||
            (arguments_.data.slug !== undefined &&
              this.types.some(
                (candidate) =>
                  candidate.id !== type.id &&
                  candidate.slug === arguments_.data.slug,
              ))
          ) {
            throw { code: "P2002" };
          }
          Object.assign(type, arguments_.data, { updatedAt: NOW });
          return structuredClone(type);
        },
      },
      auditLog: {
        create: async (arguments_: { data: Record<string, unknown> }) => {
          this.events.push("create-audit");
          if (this.failAudit) throw new Error("Simulated audit failure.");
          this.auditLogs.push(structuredClone(arguments_.data));
          return { id: `audit-${this.auditLogs.length}` };
        },
      },
    };

    this.client = {
      ...transaction,
      $transaction: async <T>(
        callback: (client: typeof transaction) => Promise<T>,
        options?: Record<string, unknown>,
      ): Promise<T> => {
        this.transactionCount += 1;
        this.transactionOptions = options;
        const snapshot = this.snapshot();
        try {
          return await callback(transaction);
        } catch (error) {
          this.restore(snapshot);
          throw error;
        }
      },
    } as unknown as PrismaClient;
  }

  serializedState(): string {
    return JSON.stringify(this.snapshot());
  }

  private actorRecord() {
    return {
      id: "actor-1",
      name: "Type Administrator",
      email: "type.admin@example.com",
      phone: null,
      isActive: true,
      mustChangePassword: false,
      userRoles: [
        {
          role: {
            id: "role-types",
            name: "TYPE_MANAGER",
            isActive: true,
            rolePermissions: this.actorPermissions.map((key) => ({
              permission: { key },
            })),
          },
        },
      ],
    };
  }

  private filterTypes(where: FakeTypeWhere): FakeDiscoveryTrailRoute[] {
    return this.types.filter(
      (type) =>
        (where.isActive === undefined || type.isActive === where.isActive) &&
        (where.name === undefined ||
          type.name
            .toLocaleLowerCase()
            .includes(where.name.contains.toLocaleLowerCase())),
    );
  }

  private sortTypes(
    types: FakeDiscoveryTrailRoute[],
    orderBy:
      | Record<string, "asc" | "desc">
      | Array<Record<string, "asc" | "desc">>,
  ): FakeDiscoveryTrailRoute[] {
    const orderings = Array.isArray(orderBy) ? orderBy : [orderBy];
    return [...types].sort((left, right) => {
      for (const ordering of orderings) {
        const [field, direction] = Object.entries(ordering)[0]!;
        const leftValue = left[field as keyof FakeDiscoveryTrailRoute];
        const rightValue = right[field as keyof FakeDiscoveryTrailRoute];
        const compared = String(leftValue ?? "").localeCompare(
          String(rightValue ?? ""),
        );
        if (compared !== 0) return direction === "asc" ? compared : -compared;
      }
      return 0;
    });
  }

  private snapshot(): FakeState {
    return structuredClone({
      types: this.types,
      auditLogs: this.auditLogs,
    });
  }

  private restore(snapshot: FakeState): void {
    this.types = snapshot.types;
    this.auditLogs = snapshot.auditLogs;
  }
}

function makeType(
  overrides: Partial<FakeDiscoveryTrailRoute> = {},
): FakeDiscoveryTrailRoute {
  return {
    id: "type-default",
    name: "Default Type",
    slug: "default-type",
    description: null,
    isActive: true,
    createdAt: new Date(NOW.getTime() - 60_000),
    updatedAt: new Date(NOW.getTime() - 60_000),
    ...overrides,
  };
}

function makeActor(
  permissions: string[] = [...TYPE_PERMISSIONS],
  overrides: Partial<AuthUser> = {},
): AuthUser {
  return {
    id: "actor-1",
    name: "Type Administrator",
    email: "type.admin@example.com",
    phone: null,
    isActive: true,
    mustChangePassword: false,
    roles: [{ id: "role-types", name: "TYPE_MANAGER" }],
    permissions,
    ...overrides,
  };
}

function actorWithout(permission: string): AuthUser {
  return makeActor(
    TYPE_PERMISSIONS.filter((candidate) => candidate !== permission),
  );
}

async function expectAuthError(
  promise: Promise<unknown>,
  code: string,
): Promise<void> {
  await assert.rejects(
    promise,
    (error: unknown) => error instanceof AuthError && error.code === code,
  );
}

function newTypeInput(
  overrides: Partial<CreateDiscoveryTrailRouteInput> = {},
): CreateDiscoveryTrailRouteInput {
  return {
    name: "Cultural Stay",
    slug: "cultural-stay",
    description: "Locally focused accommodation.",
    ...overrides,
  };
}

test("every Trail Route operation enforces its exact permission before database access", async (context) => {
  const cases: Array<{
    name: string;
    permission: string;
    run: (
      database: FakeDiscoveryTrailRouteDatabase,
      actor: AuthUser,
    ) => Promise<unknown>;
  }> = [
    {
      name: "list requires AREA_VIEW",
      permission: "AREA_VIEW",
      run: (database, actor) => listDiscoveryTrailRoutes(database.client, actor),
    },
    {
      name: "detail requires AREA_VIEW",
      permission: "AREA_VIEW",
      run: (database, actor) =>
        getDiscoveryTrailRoute(database.client, actor, "seeded-type-1"),
    },
    {
      name: "create requires AREA_CREATE",
      permission: "AREA_CREATE",
      run: (database, actor) =>
        createDiscoveryTrailRoute(database.client, actor, newTypeInput()),
    },
    {
      name: "edit requires AREA_EDIT",
      permission: "AREA_EDIT",
      run: (database, actor) =>
        updateDiscoveryTrailRoute(database.client, actor, "seeded-type-1", {
          name: "Changed",
        }),
    },
    {
      name: "disable requires AREA_DISABLE",
      permission: "AREA_DISABLE",
      run: (database, actor) =>
        disableDiscoveryTrailRoute(database.client, actor, "seeded-type-1"),
    },
    {
      name: "enable requires AREA_DISABLE",
      permission: "AREA_DISABLE",
      run: (database, actor) =>
        enableDiscoveryTrailRoute(database.client, actor, "seeded-type-1"),
    },
  ];

  for (const testCase of cases) {
    await context.test(testCase.name, async () => {
      const database = new FakeDiscoveryTrailRouteDatabase();
      const before = database.serializedState();

      await expectAuthError(
        testCase.run(database, actorWithout(testCase.permission)),
        "NOT_AUTHORIZED",
      );

      assert.equal(database.serializedState(), before);
      assert.equal(database.transactionCount, 0);
      assert.deepEqual(database.events, []);
    });
  }
});

test("the nine approved seeded Types remain compatible with the list service", async () => {
  const database = new FakeDiscoveryTrailRouteDatabase();

  const result = await listDiscoveryTrailRoutes(database.client, makeActor(), {
    pageSize: 20,
    sortBy: "name",
    sortOrder: "asc",
  });

  assert.equal(result.pagination.total, 9);
  assert.deepEqual(
    result.routes.map(({ name }) => name),
    [...SEEDED_TYPE_NAMES].sort((left, right) => left.localeCompare(right)),
  );
  assert.equal(database.auditLogs.length, 0);
});

test("list supports name search, active filter, pagination, stable sorting, and safe fields", async () => {
  const database = new FakeDiscoveryTrailRouteDatabase();
  database.types.find(({ name }) => name === "Campground")!.isActive = false;

  const result = await listDiscoveryTrailRoutes(database.client, makeActor(), {
    page: 1,
    pageSize: 1,
    search: " CAMP ",
    isActive: true,
    sortBy: "slug",
    sortOrder: "desc",
  });

  assert.deepEqual(result.pagination, {
    page: 1,
    pageSize: 1,
    total: 1,
    totalPages: 1,
  });
  assert.equal(result.routes[0]?.name, "Campsite");
  assert.deepEqual(database.lastFindManyArguments?.orderBy, [
    { slug: "desc" },
    { id: "asc" },
  ]);
  assert.equal(database.lastFindManyArguments?.skip, 0);
  assert.equal(database.lastFindManyArguments?.take, 1);
  const keys = Object.keys(result.routes[0]!).sort();
  assert.deepEqual(keys, [
    "createdAt",
    "description",
    "id",
    "isActive",
    "name",
    "slug",
    "updatedAt",
  ]);
});

test("list caps page and page size before calculating the database offset", async () => {
  const database = new FakeDiscoveryTrailRouteDatabase();

  const result = await listDiscoveryTrailRoutes(database.client, makeActor(), {
    page: Number.MAX_SAFE_INTEGER,
    pageSize: Number.MAX_SAFE_INTEGER,
  });

  assert.equal(result.pagination.page, 100_000);
  assert.equal(result.pagination.pageSize, 100);
  assert.equal(database.lastFindManyArguments?.skip, 9_999_900);
  assert.equal(database.lastFindManyArguments?.take, 100);
});

test("create trims values, normalizes slug, defaults active, and audits atomically", async () => {
  const database = new FakeDiscoveryTrailRouteDatabase();

  const result = await createDiscoveryTrailRoute(database.client, makeActor(), {
    name: "  Cultural & Heritage Stay  ",
    slug: "  Cultural & Heritage_Stay  ",
    description: "  Community-operated accommodation.  ",
  });

  assert.equal(result.name, "Cultural & Heritage Stay");
  assert.equal(result.slug, "cultural-heritage-stay");
  assert.equal(result.description, "Community-operated accommodation.");
  assert.equal(result.isActive, true);
  assert.equal(database.types.length, 10);
  assert.equal(database.auditLogs[0]?.action, "DISCOVERY_TRAIL_ROUTE_CREATED");
  assert.equal(database.auditLogs[0]?.entityType, "DiscoveryTrailRoute");
  assert.equal(database.transactionOptions?.isolationLevel, "Serializable");
});

test("slug normalization is predictable and duplicate normalized slugs are rejected", async () => {
  assert.equal(
    normalizeDiscoveryTrailRouteSlug("  Café's__Tour  Operator  "),
    "cafes-tour-operator",
  );

  const database = new FakeDiscoveryTrailRouteDatabase();
  const before = database.serializedState();
  await expectAuthError(
    createDiscoveryTrailRoute(
      database.client,
      makeActor(),
      newTypeInput({ slug: "  HOTEL  " }),
    ),
    "TRAIL_ROUTE_CONFLICT",
  );
  assert.equal(database.serializedState(), before);
});

test("a concurrent database uniqueness conflict maps to TRAIL_ROUTE_CONFLICT safely", async () => {
  const database = new FakeDiscoveryTrailRouteDatabase();
  database.forceUniqueConflict = true;
  const before = database.serializedState();

  await expectAuthError(
    createDiscoveryTrailRoute(database.client, makeActor(), newTypeInput()),
    "TRAIL_ROUTE_CONFLICT",
  );

  assert.equal(database.serializedState(), before);
});

test("name-only edit preserves slug while an explicit slug edit is normalized", async () => {
  const database = new FakeDiscoveryTrailRouteDatabase();
  const originalSlug = database.types[0]!.slug;

  const renamed = await updateDiscoveryTrailRoute(
    database.client,
    makeActor(),
    "seeded-type-1",
    { name: "  Boutique Hotel  " },
  );
  assert.equal(renamed.name, "Boutique Hotel");
  assert.equal(renamed.slug, originalSlug);

  const updated = await updateDiscoveryTrailRoute(
    database.client,
    makeActor(),
    "seeded-type-1",
    { slug: " Boutique__Hotel ", description: "   " },
  );
  assert.equal(updated.slug, "boutique-hotel");
  assert.equal(updated.description, null);
  assert.deepEqual(
    database.auditLogs.map(({ action }) => action),
    ["DISCOVERY_TRAIL_ROUTE_UPDATED", "DISCOVERY_TRAIL_ROUTE_UPDATED"],
  );
});

test("generic edit whitelists fields and cannot change active or timestamp state", async () => {
  const database = new FakeDiscoveryTrailRouteDatabase();
  const target = database.types[0]!;
  const originalCreatedAt = new Date(target.createdAt);
  const input = {
    name: "Safe Name",
    isActive: false,
    createdAt: NOW,
    updatedAt: new Date(0),
  } as UpdateDiscoveryTrailRouteInput & Record<string, unknown>;

  const result = await updateDiscoveryTrailRoute(
    database.client,
    makeActor(),
    target.id,
    input,
  );

  assert.equal(result.name, "Safe Name");
  assert.equal(result.isActive, true);
  assert.deepEqual(result.createdAt, originalCreatedAt);
  assert.deepEqual(result.updatedAt, NOW);
  assert.equal(JSON.stringify(database.auditLogs).includes("createdAt"), false);
});

test("disable and enable preserve the row and emit exact audit actions", async () => {
  const database = new FakeDiscoveryTrailRouteDatabase();
  const targetId = "seeded-type-1";
  const rowCount = database.types.length;

  const disabled = await disableDiscoveryTrailRoute(
    database.client,
    makeActor(),
    targetId,
  );
  assert.equal(disabled.isActive, false);
  assert.equal(database.types.length, rowCount);
  assert.equal(database.types.some(({ id }) => id === targetId), true);

  const enabled = await enableDiscoveryTrailRoute(
    database.client,
    makeActor(),
    targetId,
  );
  assert.equal(enabled.isActive, true);
  assert.equal(database.types.length, rowCount);
  assert.deepEqual(
    database.auditLogs.map(({ action }) => action),
    ["DISCOVERY_TRAIL_ROUTE_DISABLED", "DISCOVERY_TRAIL_ROUTE_ENABLED"],
  );
});

test("missing Type and invalid input return predictable safe errors", async () => {
  const database = new FakeDiscoveryTrailRouteDatabase();

  await expectAuthError(
    getDiscoveryTrailRoute(database.client, makeActor(), "missing-type"),
    "TRAIL_ROUTE_NOT_FOUND",
  );
  await expectAuthError(
    createDiscoveryTrailRoute(
      database.client,
      makeActor(),
      newTypeInput({ name: "   " }),
    ),
    "VALIDATION_ERROR",
  );
  await expectAuthError(
    updateDiscoveryTrailRoute(database.client, makeActor(), "seeded-type-1", {}),
    "VALIDATION_ERROR",
  );
});

test("mutation request schemas reject generic active-state changes and unsafe query fields", () => {
  assert.equal(
    createDiscoveryTrailRouteRequestSchema.safeParse({
      ...newTypeInput(),
      isActive: false,
    }).success,
    false,
  );
  assert.equal(
    updateDiscoveryTrailRouteRequestSchema.safeParse({ isActive: false }).success,
    false,
  );
  assert.equal(
    discoveryTrailRouteListQuerySchema.safeParse({ sortBy: "passwordHash" }).success,
    false,
  );
});

test("write transactions recheck the actor's current database permission", async () => {
  const database = new FakeDiscoveryTrailRouteDatabase();
  database.actorPermissions = [];
  const before = database.serializedState();

  await expectAuthError(
    createDiscoveryTrailRoute(database.client, makeActor(), newTypeInput()),
    "NOT_AUTHORIZED",
  );

  assert.equal(database.serializedState(), before);
  assert.equal(database.events.includes("create-type"), false);
  assert.equal(database.auditLogs.length, 0);
});

test("audit failures roll back create, update, disable, and enable writes", async (context) => {
  const cases: Array<{
    name: string;
    prepare?: (database: FakeDiscoveryTrailRouteDatabase) => void;
    run: (database: FakeDiscoveryTrailRouteDatabase) => Promise<unknown>;
  }> = [
    {
      name: "create",
      run: (database) =>
        createDiscoveryTrailRoute(database.client, makeActor(), newTypeInput()),
    },
    {
      name: "update",
      run: (database) =>
        updateDiscoveryTrailRoute(database.client, makeActor(), "seeded-type-1", {
          name: "Rolled Back",
        }),
    },
    {
      name: "disable",
      run: (database) =>
        disableDiscoveryTrailRoute(database.client, makeActor(), "seeded-type-1"),
    },
    {
      name: "enable",
      prepare: (database) => {
        database.types[0]!.isActive = false;
      },
      run: (database) =>
        enableDiscoveryTrailRoute(database.client, makeActor(), "seeded-type-1"),
    },
  ];

  for (const testCase of cases) {
    await context.test(testCase.name, async () => {
      const database = new FakeDiscoveryTrailRouteDatabase();
      testCase.prepare?.(database);
      database.failAudit = true;
      const before = database.serializedState();

      await assert.rejects(testCase.run(database), /Simulated audit failure/);

      assert.equal(database.serializedState(), before);
      assert.equal(database.auditLogs.length, 0);
    });
  }
});

test("every Trail Route mutation route rejects cross-origin requests before authentication", async (context) => {
  const typeId = "00000000-0000-4000-8000-000000000001";
  const routeContext = () => ({ params: Promise.resolve({ id: typeId }) });
  const cases: Array<{
    name: string;
    method: string;
    path: string;
    invoke: (request: Request) => Promise<Response>;
  }> = [
    {
      name: "create",
      method: "POST",
      path: "/api/discovery-trail-routes",
      invoke: createTypeRoute,
    },
    {
      name: "edit",
      method: "PATCH",
      path: `/api/discovery-trail-routes/${typeId}`,
      invoke: (request) => updateTypeRoute(request, routeContext()),
    },
    {
      name: "disable",
      method: "POST",
      path: `/api/discovery-trail-routes/${typeId}/disable`,
      invoke: (request) => disableTypeRoute(request, routeContext()),
    },
    {
      name: "enable",
      method: "POST",
      path: `/api/discovery-trail-routes/${typeId}/enable`,
      invoke: (request) => enableTypeRoute(request, routeContext()),
    },
  ];

  for (const testCase of cases) {
    await context.test(testCase.name, async () => {
      const response = await testCase.invoke(
        new Request(`http://localhost:3000${testCase.path}`, {
          method: testCase.method,
          headers: { origin: "https://attacker.example" },
        }),
      );

      assert.equal(response.status, 403);
      assert.deepEqual(await response.json(), {
        error: {
          code: "NOT_AUTHORIZED",
          message: "Request origin is not allowed.",
        },
      });
    });
  }
});
