import assert from "node:assert/strict";
import test from "node:test";

import { Prisma, type PrismaClient } from "@prisma/client";

import { POST as createAreaRoute } from "@/app/api/discovery-areas/route";
import { PATCH as updateAreaRoute } from "@/app/api/discovery-areas/[id]/route";
import { POST as disableAreaRoute } from "@/app/api/discovery-areas/[id]/disable/route";
import { POST as enableAreaRoute } from "@/app/api/discovery-areas/[id]/enable/route";
import { AuthError } from "@/server/auth/errors";
import type { AuthUser } from "@/server/auth/types";

import {
  buildDiscoveryAreaTree,
  createDiscoveryArea,
  disableDiscoveryArea,
  enableDiscoveryArea,
  getDiscoveryAreaTree,
  listDiscoveryAreas,
  updateDiscoveryArea,
  type ManagedDiscoveryArea,
} from "./discovery-areas";

const NOW = new Date("2026-10-06T04:00:00.000Z");
const ACTOR_ID = "user-area-actor";
const ALL_AREA_PERMISSIONS = [
  "AREA_VIEW",
  "AREA_CREATE",
  "AREA_EDIT",
  "AREA_DISABLE",
] as const;

type FakeArea = {
  id: string;
  name: string;
  slug: string;
  areaType: string | null;
  description: string | null;
  parentId: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
};

type FakeLocation = {
  latitude: number;
  longitude: number;
};

type AreaWhere = {
  isActive?: boolean;
  parentId?: string | null;
  areaType?: { equals: string };
  name?: { contains: string };
};

type AreaFindManyArguments = {
  where?: AreaWhere;
  orderBy?: Array<Record<string, "asc" | "desc">>;
  skip?: number;
  take?: number;
};

type AreaCreateArguments = {
  data: {
    name: string;
    slug: string;
    areaType: string | null;
    description: string | null;
    parentId: string | null;
    isActive: boolean;
  };
};

type AreaUpdateArguments = {
  where: { id: string };
  data: Record<string, unknown>;
};

type DatabaseSnapshot = {
  areas: FakeArea[];
  locations: Map<string, FakeLocation | null>;
  boundaries: Map<string, unknown>;
  auditLogs: Array<Record<string, unknown>>;
  nextAreaNumber: number;
};

class FakeDiscoveryAreaDatabase {
  areas: FakeArea[];
  locations = new Map<string, FakeLocation | null>();
  boundaries = new Map<string, unknown>();
  auditLogs: Array<Record<string, unknown>> = [];
  events: string[] = [];
  actorPermissions: string[] = [...ALL_AREA_PERMISSIONS];
  failAudit = false;
  serializationFailuresRemaining = 0;
  transactionCount = 0;
  transactionOptions: Record<string, unknown> | undefined;
  nextAreaNumber = 1;
  lastFindManyArguments: AreaFindManyArguments | undefined;
  private hierarchyLockTail: Promise<void> = Promise.resolve();

  readonly client: PrismaClient;

  constructor(areas: FakeArea[] = []) {
    this.areas = structuredClone(areas);
    this.nextAreaNumber = areas.length + 1;

    const transaction = {
      $executeRaw: async (
        query: TemplateStringsArray,
        ...values: unknown[]
      ): Promise<number> => {
        const text = query.join("<parameter>");
        if (text.includes("pg_advisory_xact_lock")) {
          this.events.push("hierarchy-lock");
          assert.equal(values.length, 1);
          assert.equal(typeof values[0], "bigint");
          return 1;
        }

        if (text.includes('SET "location" = NULL')) {
          this.events.push("clear-location");
          const areaId = String(values[0]);
          this.locations.set(areaId, null);
          return this.areas.some(({ id }) => id === areaId) ? 1 : 0;
        }

        if (text.includes("ST_MakePoint")) {
          this.events.push("write-location");
          const [longitude, latitude, areaIdValue] = values;
          const areaId = String(areaIdValue);
          this.locations.set(areaId, {
            latitude: Number(latitude),
            longitude: Number(longitude),
          });
          return this.areas.some(({ id }) => id === areaId) ? 1 : 0;
        }

        throw new Error(`Unexpected raw execution in fake: ${text}`);
      },
      $queryRaw: async (query: Prisma.Sql): Promise<unknown> => {
        this.events.push("read-gis");
        const includeBoundary = query.strings.join("").includes("ST_AsGeoJSON");
        return query.values.map((areaIdValue) => {
          const id = String(areaIdValue);
          const location = this.locations.get(id) ?? null;
          const boundary = this.boundaries.get(id);
          return {
            id,
            latitude: location?.latitude ?? null,
            longitude: location?.longitude ?? null,
            hasBoundary: boundary !== undefined && boundary !== null,
            ...(includeBoundary ? { boundary: boundary ?? null } : {}),
          };
        });
      },
      user: {
        findUnique: async (arguments_: { where: { id: string } }) => {
          this.events.push("authorize-actor");
          return arguments_.where.id === ACTOR_ID ? this.actorRecord() : null;
        },
      },
      discoveryArea: {
        findMany: async (arguments_: AreaFindManyArguments = {}) => {
          this.events.push("find-areas");
          this.lastFindManyArguments = structuredClone(arguments_);
          let records = this.filterAreas(arguments_.where);
          records = this.sortAreas(records, arguments_.orderBy);
          if (arguments_.skip !== undefined) {
            records = records.slice(
              arguments_.skip,
              arguments_.skip + (arguments_.take ?? records.length),
            );
          }
          return records.map((area) => this.withParent(area));
        },
        count: async (arguments_: { where?: AreaWhere } = {}) =>
          this.filterAreas(arguments_.where).length,
        findUnique: async (arguments_: { where: { id: string } }) => {
          this.events.push("find-area");
          const area = this.areas.find(({ id }) => id === arguments_.where.id);
          return area ? this.withParent(area) : null;
        },
        create: async (arguments_: AreaCreateArguments) => {
          this.events.push("create-area");
          if (this.areas.some(({ slug }) => slug === arguments_.data.slug)) {
            throw { code: "P2002" };
          }
          const area = makeArea({
            ...arguments_.data,
            id: `area-created-${this.nextAreaNumber}`,
            createdAt: NOW,
            updatedAt: NOW,
          });
          this.nextAreaNumber += 1;
          this.areas.push(area);
          return this.withParent(area);
        },
        update: async (arguments_: AreaUpdateArguments) => {
          this.events.push("update-area");
          const area = this.areas.find(({ id }) => id === arguments_.where.id);
          if (!area) throw { code: "P2025" };

          const slug = arguments_.data.slug;
          if (
            typeof slug === "string" &&
            this.areas.some(
              (candidate) =>
                candidate.id !== area.id && candidate.slug === slug,
            )
          ) {
            throw { code: "P2002" };
          }

          for (const field of [
            "name",
            "slug",
            "areaType",
            "description",
            "isActive",
          ] as const) {
            if (field in arguments_.data) {
              Object.assign(area, { [field]: arguments_.data[field] });
            }
          }
          const parent = arguments_.data.parent;
          if (parent && typeof parent === "object") {
            if (
              "connect" in parent &&
              parent.connect &&
              typeof parent.connect === "object" &&
              "id" in parent.connect
            ) {
              area.parentId = String(parent.connect.id);
            } else if ("disconnect" in parent && parent.disconnect) {
              area.parentId = null;
            }
          }
          area.updatedAt = NOW;
          return { id: area.id };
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
        let snapshot: DatabaseSnapshot | null = null;
        const lockState: { release?: () => void } = {};
        const scopedTransaction = {
          ...transaction,
          $executeRaw: async (
            query: TemplateStringsArray,
            ...values: unknown[]
          ): Promise<number> => {
            if (query.join("").includes("pg_advisory_xact_lock")) {
              lockState.release = await this.acquireHierarchyMutex();
              // READ COMMITTED validates against the graph after a waiter gets
              // the lock, so take the fake rollback snapshot at that point.
              snapshot = this.snapshot();
            }
            return transaction.$executeRaw(query, ...values);
          },
        };
        try {
          const result = await callback(scopedTransaction);
          if (this.serializationFailuresRemaining > 0) {
            this.serializationFailuresRemaining -= 1;
            throw { code: "P2034" };
          }
          return result;
        } catch (error) {
          if (snapshot) this.restore(snapshot);
          throw error;
        } finally {
          lockState.release?.();
        }
      },
    } as unknown as PrismaClient;
  }

  serializedState(): string {
    return JSON.stringify({
      areas: this.areas,
      locations: [...this.locations.entries()],
      boundaries: [...this.boundaries.entries()],
      auditLogs: this.auditLogs,
      nextAreaNumber: this.nextAreaNumber,
    });
  }

  private snapshot(): DatabaseSnapshot {
    return structuredClone({
      areas: this.areas,
      locations: this.locations,
      boundaries: this.boundaries,
      auditLogs: this.auditLogs,
      nextAreaNumber: this.nextAreaNumber,
    });
  }

  private restore(snapshot: DatabaseSnapshot): void {
    this.areas = snapshot.areas;
    this.locations = snapshot.locations;
    this.boundaries = snapshot.boundaries;
    this.auditLogs = snapshot.auditLogs;
    this.nextAreaNumber = snapshot.nextAreaNumber;
  }

  private async acquireHierarchyMutex(): Promise<() => void> {
    const previousHolder = this.hierarchyLockTail;
    let releaseCurrent!: () => void;
    this.hierarchyLockTail = new Promise<void>((resolve) => {
      releaseCurrent = resolve;
    });
    await previousHolder;
    return releaseCurrent;
  }

  private filterAreas(where: AreaWhere | undefined): FakeArea[] {
    return this.areas.filter((area) => {
      if (where?.isActive !== undefined && area.isActive !== where.isActive) {
        return false;
      }
      if (where && "parentId" in where && area.parentId !== where.parentId) {
        return false;
      }
      if (
        where?.areaType &&
        (area.areaType ?? "").toLowerCase() !==
          where.areaType.equals.toLowerCase()
      ) {
        return false;
      }
      if (
        where?.name &&
        !area.name.toLowerCase().includes(where.name.contains.toLowerCase())
      ) {
        return false;
      }
      return true;
    });
  }

  private sortAreas(
    records: FakeArea[],
    orderBy: AreaFindManyArguments["orderBy"],
  ): FakeArea[] {
    const clauses = orderBy ?? [{ name: "asc" }, { id: "asc" }];
    return records.sort((left, right) => {
      for (const clause of clauses) {
        const [field, direction] = Object.entries(clause)[0];
        const leftValue = left[field as keyof FakeArea];
        const rightValue = right[field as keyof FakeArea];
        if (leftValue === rightValue) continue;
        if (leftValue === null) return direction === "asc" ? -1 : 1;
        if (rightValue === null) return direction === "asc" ? 1 : -1;
        const comparison =
          leftValue instanceof Date && rightValue instanceof Date
            ? leftValue.getTime() - rightValue.getTime()
            : String(leftValue).localeCompare(String(rightValue));
        if (comparison !== 0) return direction === "asc" ? comparison : -comparison;
      }
      return 0;
    });
  }

  private withParent(area: FakeArea) {
    const parent = area.parentId
      ? this.areas.find(({ id }) => id === area.parentId)
      : undefined;
    return {
      ...structuredClone(area),
      parent: parent
        ? {
            id: parent.id,
            name: parent.name,
            slug: parent.slug,
            isActive: parent.isActive,
          }
        : null,
    };
  }

  private actorRecord() {
    return {
      id: ACTOR_ID,
      name: "Area Administrator",
      email: "area-admin@example.com",
      phone: null,
      isActive: true,
      mustChangePassword: false,
      userRoles: [
        {
          role: {
            id: "role-area-admin",
            name: "ADMIN",
            isActive: true,
            rolePermissions: this.actorPermissions.map((key) => ({
              permission: { key },
            })),
          },
        },
      ],
    };
  }
}

function makeArea(overrides: Partial<FakeArea> = {}): FakeArea {
  const id = overrides.id ?? "area-root";
  return {
    id,
    name: overrides.name ?? "Root Area",
    slug: overrides.slug ?? id,
    areaType: overrides.areaType ?? null,
    description: overrides.description ?? null,
    parentId: overrides.parentId ?? null,
    isActive: overrides.isActive ?? true,
    createdAt: overrides.createdAt ?? NOW,
    updatedAt: overrides.updatedAt ?? NOW,
  };
}

function makeActor(permissions: readonly string[] = ALL_AREA_PERMISSIONS): AuthUser {
  return {
    id: ACTOR_ID,
    name: "Area Administrator",
    email: "area-admin@example.com",
    phone: null,
    isActive: true,
    mustChangePassword: false,
    roles: [{ id: "role-area-admin", name: "ADMIN" }],
    permissions: [...permissions],
  };
}

function managedArea(overrides: Partial<ManagedDiscoveryArea>): ManagedDiscoveryArea {
  const id = overrides.id ?? "managed-area";
  return {
    id,
    name: overrides.name ?? id,
    nameNe: overrides.nameNe ?? null,
    slug: overrides.slug ?? id,
    areaType: overrides.areaType ?? null,
    description: overrides.description ?? null,
    geographicContext: overrides.geographicContext ?? null,
    nameSource: overrides.nameSource ?? "MANUAL",
    reviewStatus: overrides.reviewStatus ?? "APPROVED",
    reviewedAt: overrides.reviewedAt ?? null,
    osmType: overrides.osmType ?? null,
    osmId: overrides.osmId ?? null,
    archivedAt: overrides.archivedAt ?? null,
    archiveReason: overrides.archiveReason ?? null,
    mergedIntoId: overrides.mergedIntoId ?? null,
    parentId: overrides.parentId ?? null,
    parent: overrides.parent ?? null,
    location: overrides.location ?? null,
    hasBoundary: overrides.hasBoundary ?? false,
    isActive: overrides.isActive ?? true,
    createdAt: overrides.createdAt ?? NOW,
    updatedAt: overrides.updatedAt ?? NOW,
  };
}

async function expectErrorCode(
  promise: Promise<unknown>,
  code: AuthError["code"],
): Promise<void> {
  await assert.rejects(
    promise,
    (error: unknown) => error instanceof AuthError && error.code === code,
  );
}

function flattenTree(
  nodes: ReturnType<typeof buildDiscoveryAreaTree>,
): ReturnType<typeof buildDiscoveryAreaTree>[number][] {
  return nodes.flatMap((node) => [node, ...flattenTree(node.children)]);
}

test("Area operations enforce their dedicated permissions", async () => {
  const database = new FakeDiscoveryAreaDatabase([makeArea()]);
  const actor = makeActor([]);

  await expectErrorCode(
    listDiscoveryAreas(database.client, actor),
    "NOT_AUTHORIZED",
  );
  await expectErrorCode(
    createDiscoveryArea(database.client, actor, {
      name: "Province",
      slug: "province",
    }),
    "NOT_AUTHORIZED",
  );
  await expectErrorCode(
    updateDiscoveryArea(database.client, actor, "area-root", {
      name: "Updated",
    }),
    "NOT_AUTHORIZED",
  );
  await expectErrorCode(
    disableDiscoveryArea(database.client, actor, "area-root"),
    "NOT_AUTHORIZED",
  );
  assert.equal(database.transactionCount, 0);
});

test("AREA_VIEW lists and builds hierarchy only for authorized users", async () => {
  const database = new FakeDiscoveryAreaDatabase([
    makeArea({ id: "root-b", name: "Beta", slug: "beta" }),
    makeArea({ id: "root-a", name: "Alpha", slug: "alpha" }),
    makeArea({
      id: "child",
      name: "Child",
      slug: "child",
      parentId: "root-a",
    }),
  ]);
  const actor = makeActor(["AREA_VIEW"]);

  const list = await listDiscoveryAreas(database.client, actor, {
    page: 1,
    pageSize: 2,
  });
  assert.deepEqual(
    list.areas.map(({ name }) => name),
    ["Alpha", "Beta"],
  );
  assert.deepEqual(list.pagination, {
    page: 1,
    pageSize: 2,
    total: 3,
    totalPages: 2,
  });

  const tree = await getDiscoveryAreaTree(database.client, actor);
  assert.deepEqual(
    tree.map(({ id }) => id),
    ["root-a", "root-b"],
  );
  assert.deepEqual(tree[0].children.map(({ id }) => id), ["child"]);
});

test("Area list combines search, type, state, parent, pagination, and stable whitelisted sorting", async () => {
  const parent = makeArea({ id: "parent", name: "Parent", slug: "parent" });
  const records = [
    parent,
    makeArea({
      id: "city-a",
      name: "Kathmandu Core",
      slug: "kathmandu-a",
      areaType: "City",
      parentId: parent.id,
    }),
    makeArea({
      id: "city-z",
      name: "Kathmandu Center",
      slug: "kathmandu-z",
      areaType: "city",
      parentId: parent.id,
    }),
    makeArea({
      id: "inactive-village",
      name: "Kathmandu Rural",
      slug: "kathmandu-rural",
      areaType: "Village",
      parentId: parent.id,
      isActive: false,
    }),
    makeArea({
      id: "other-root",
      name: "Kathmandu Outside",
      slug: "kathmandu-outside",
      areaType: "City",
    }),
  ];
  const database = new FakeDiscoveryAreaDatabase(records);
  const actor = makeActor(["AREA_VIEW"]);

  const result = await listDiscoveryAreas(database.client, actor, {
    page: 1,
    pageSize: 1,
    search: " kathmandu ",
    areaType: " CITY ",
    isActive: true,
    parentId: parent.id,
    sortBy: "slug",
    sortOrder: "desc",
  });

  assert.deepEqual(result.areas.map(({ id }) => id), ["city-z"]);
  assert.deepEqual(result.pagination, {
    page: 1,
    pageSize: 1,
    total: 2,
    totalPages: 2,
  });
  assert.deepEqual(database.lastFindManyArguments?.orderBy, [
    { slug: "desc" },
    { id: "asc" },
  ]);

  const roots = await listDiscoveryAreas(database.client, actor, {
    parentId: null,
  });
  assert.deepEqual(
    roots.areas.map(({ id }) => id),
    ["other-root", "parent"],
  );
});

test("creates root and child Areas transactionally with normalized data and audits", async () => {
  const database = new FakeDiscoveryAreaDatabase();
  const actor = makeActor(["AREA_CREATE"]);

  const root = await createDiscoveryArea(database.client, actor, {
    name: "  Kathmandu Valley  ",
    slug: " Kathmandu VALLEY ",
    areaType: "  Tourism Area ",
    description: "  Root destination  ",
  });
  const child = await createDiscoveryArea(database.client, actor, {
    name: "Thamel",
    slug: "Thamel",
    parentId: root.id,
  });

  assert.equal(root.name, "Kathmandu Valley");
  assert.equal(root.slug, "kathmandu-valley");
  assert.equal(root.parentId, null);
  assert.equal(child.parentId, root.id);
  assert.equal(child.parent?.id, root.id);
  assert.deepEqual(
    database.auditLogs.map(({ action }) => action),
    ["DISCOVERY_AREA_CREATED", "DISCOVERY_AREA_CREATED"],
  );
  assert.equal(database.events[0], "hierarchy-lock");
});

test("rejects missing and inactive parents without leaving partial records", async () => {
  const inactive = makeArea({
    id: "inactive-parent",
    slug: "inactive-parent",
    isActive: false,
  });
  const database = new FakeDiscoveryAreaDatabase([inactive]);
  const actor = makeActor(["AREA_CREATE"]);
  const baseline = database.serializedState();

  await expectErrorCode(
    createDiscoveryArea(database.client, actor, {
      name: "Missing Parent Child",
      slug: "missing-parent-child",
      parentId: "missing-parent",
    }),
    "AREA_PARENT_NOT_FOUND",
  );
  assert.equal(database.serializedState(), baseline);

  await expectErrorCode(
    createDiscoveryArea(database.client, actor, {
      name: "Inactive Parent Child",
      slug: "inactive-parent-child",
      parentId: inactive.id,
    }),
    "AREA_PARENT_INACTIVE",
  );
  assert.equal(database.serializedState(), baseline);
});

test("edits reject missing or newly assigned inactive parents", async () => {
  const target = makeArea({ id: "target", slug: "target" });
  const inactive = makeArea({
    id: "inactive-parent",
    slug: "inactive-parent",
    isActive: false,
  });
  const database = new FakeDiscoveryAreaDatabase([target, inactive]);
  const actor = makeActor(["AREA_EDIT"]);
  const baseline = database.serializedState();

  await expectErrorCode(
    updateDiscoveryArea(database.client, actor, target.id, {
      parentId: "missing-parent",
    }),
    "AREA_PARENT_NOT_FOUND",
  );
  await expectErrorCode(
    updateDiscoveryArea(database.client, actor, target.id, {
      parentId: inactive.id,
    }),
    "AREA_PARENT_INACTIVE",
  );
  assert.equal(database.serializedState(), baseline);
});

test("an existing inactive parent does not block metadata edits or same-parent resubmission", async () => {
  const inactiveParent = makeArea({
    id: "inactive-parent",
    slug: "inactive-parent",
    isActive: false,
  });
  const otherInactiveParent = makeArea({
    id: "other-inactive-parent",
    slug: "other-inactive-parent",
    isActive: false,
  });
  const child = makeArea({
    id: "child",
    slug: "child",
    parentId: inactiveParent.id,
  });
  const database = new FakeDiscoveryAreaDatabase([
    inactiveParent,
    otherInactiveParent,
    child,
  ]);
  const actor = makeActor(["AREA_EDIT"]);

  const metadataEdit = await updateDiscoveryArea(
    database.client,
    actor,
    child.id,
    { name: "Updated Child" },
  );
  assert.equal(metadataEdit.parentId, inactiveParent.id);

  const sameParent = await updateDiscoveryArea(
    database.client,
    actor,
    child.id,
    { parentId: inactiveParent.id, description: "Still attached" },
  );
  assert.equal(sameParent.parentId, inactiveParent.id);
  assert.equal(sameParent.description, "Still attached");

  await expectErrorCode(
    updateDiscoveryArea(database.client, actor, child.id, {
      parentId: otherInactiveParent.id,
    }),
    "AREA_PARENT_INACTIVE",
  );
  assert.equal(
    database.areas.find(({ id }) => id === child.id)?.parentId,
    inactiveParent.id,
  );
});

test("rejects self-parenting and direct descendant cycles", async () => {
  const root = makeArea({ id: "root", slug: "root" });
  const child = makeArea({
    id: "child",
    slug: "child",
    parentId: root.id,
  });
  const database = new FakeDiscoveryAreaDatabase([root, child]);
  const actor = makeActor(["AREA_EDIT"]);

  await expectErrorCode(
    updateDiscoveryArea(database.client, actor, root.id, {
      parentId: root.id,
    }),
    "AREA_HIERARCHY_CYCLE",
  );
  await expectErrorCode(
    updateDiscoveryArea(database.client, actor, root.id, {
      parentId: child.id,
    }),
    "AREA_HIERARCHY_CYCLE",
  );
  assert.equal(database.areas.find(({ id }) => id === root.id)?.parentId, null);
  assert.equal(database.auditLogs.length, 0);
});

test("rejects a multi-level descendant becoming an ancestor", async () => {
  const root = makeArea({ id: "root", slug: "root" });
  const district = makeArea({
    id: "district",
    slug: "district",
    parentId: root.id,
  });
  const locality = makeArea({
    id: "locality",
    slug: "locality",
    parentId: district.id,
  });
  const database = new FakeDiscoveryAreaDatabase([root, district, locality]);

  await expectErrorCode(
    updateDiscoveryArea(database.client, makeActor(["AREA_EDIT"]), root.id, {
      parentId: locality.id,
    }),
    "AREA_HIERARCHY_CYCLE",
  );
  assert.equal(database.areas.find(({ id }) => id === root.id)?.parentId, null);
});

test("simultaneous opposite parent changes cannot both commit", async () => {
  const first = makeArea({ id: "first", slug: "first" });
  const second = makeArea({ id: "second", slug: "second" });
  const database = new FakeDiscoveryAreaDatabase([first, second]);
  const actor = makeActor(["AREA_EDIT"]);

  const results = await Promise.allSettled([
    updateDiscoveryArea(database.client, actor, first.id, {
      parentId: second.id,
    }),
    updateDiscoveryArea(database.client, actor, second.id, {
      parentId: first.id,
    }),
  ]);

  assert.equal(
    results.filter(({ status }) => status === "fulfilled").length,
    1,
  );
  const rejected = results.find(({ status }) => status === "rejected");
  assert.equal(rejected?.status, "rejected");
  if (rejected?.status === "rejected") {
    assert.equal(rejected.reason instanceof AuthError, true);
    assert.equal((rejected.reason as AuthError).code, "AREA_HIERARCHY_CYCLE");
  }
  const storedFirst = database.areas.find(({ id }) => id === first.id)!;
  const storedSecond = database.areas.find(({ id }) => id === second.id)!;
  assert.equal(
    storedFirst.parentId === storedSecond.id &&
      storedSecond.parentId === storedFirst.id,
    false,
  );
  assert.equal(database.auditLogs.length, 1);
});

test("does not attach a new Area to an already malformed cyclic component", async () => {
  const first = makeArea({
    id: "cycle-a",
    slug: "cycle-a",
    parentId: "cycle-b",
  });
  const second = makeArea({
    id: "cycle-b",
    slug: "cycle-b",
    parentId: "cycle-a",
  });
  const database = new FakeDiscoveryAreaDatabase([first, second]);
  const baseline = database.serializedState();

  await expectErrorCode(
    createDiscoveryArea(database.client, makeActor(["AREA_CREATE"]), {
      name: "New Child",
      slug: "new-child",
      parentId: first.id,
    }),
    "AREA_HIERARCHY_CYCLE",
  );
  assert.equal(database.serializedState(), baseline);
});

test("defensive tree generation is stable, finite, and flags malformed data", () => {
  const input = [
    managedArea({ id: "z-root", name: "Zulu", slug: "zulu" }),
    managedArea({ id: "a-root", name: "Alpha", slug: "alpha" }),
    managedArea({
      id: "orphan",
      name: "Orphan",
      slug: "orphan",
      parentId: "missing",
    }),
    managedArea({
      id: "cycle-a",
      name: "Cycle A",
      slug: "cycle-a",
      parentId: "cycle-b",
    }),
    managedArea({
      id: "cycle-b",
      name: "Cycle B",
      slug: "cycle-b",
      parentId: "cycle-a",
    }),
  ];

  const first = buildDiscoveryAreaTree(input);
  const second = buildDiscoveryAreaTree([...input].reverse());
  assert.deepEqual(first, second);

  const flattened = flattenTree(first);
  assert.equal(flattened.length, input.length);
  assert.equal(new Set(flattened.map(({ id }) => id)).size, input.length);
  assert.deepEqual(first.slice(0, 3).map(({ id }) => id), [
    "a-root",
    "orphan",
    "z-root",
  ]);
  assert.equal(
    flattened.find(({ id }) => id === "orphan")?.hierarchyIssue,
    true,
  );
  assert.equal(
    flattened.some(
      ({ id, hierarchyIssue }) =>
        id.startsWith("cycle-") && hierarchyIssue === true,
    ),
    true,
  );
});

test("disable and enable preserve children and audit only real state changes", async () => {
  const parent = makeArea({ id: "parent", slug: "parent" });
  const child = makeArea({
    id: "child",
    slug: "child",
    parentId: parent.id,
  });
  const database = new FakeDiscoveryAreaDatabase([parent, child]);
  const actor = makeActor(["AREA_DISABLE"]);

  const disabled = await disableDiscoveryArea(database.client, actor, parent.id);
  assert.equal(disabled.isActive, false);
  assert.equal(
    database.areas.find(({ id }) => id === child.id)?.parentId,
    parent.id,
  );

  await disableDiscoveryArea(database.client, actor, parent.id);
  assert.equal(database.auditLogs.length, 1);

  const enabled = await enableDiscoveryArea(database.client, actor, parent.id);
  assert.equal(enabled.isActive, true);
  assert.equal(
    database.areas.find(({ id }) => id === child.id)?.parentId,
    parent.id,
  );
  assert.deepEqual(
    database.auditLogs.map(({ action }) => action),
    ["DISCOVERY_AREA_DISABLED", "DISCOVERY_AREA_ENABLED"],
  );
});

test("duplicate slugs map to AREA_SLUG_EXISTS without partial audit data", async () => {
  const existing = makeArea({ id: "existing", slug: "duplicate" });
  const database = new FakeDiscoveryAreaDatabase([existing]);
  const baseline = database.serializedState();

  await expectErrorCode(
    createDiscoveryArea(database.client, makeActor(["AREA_CREATE"]), {
      name: "Duplicate",
      slug: " DUPLICATE ",
    }),
    "AREA_SLUG_EXISTS",
  );
  assert.equal(database.serializedState(), baseline);

  const second = makeArea({ id: "second", slug: "second" });
  const updateDatabase = new FakeDiscoveryAreaDatabase([existing, second]);
  const updateBaseline = updateDatabase.serializedState();
  await expectErrorCode(
    updateDiscoveryArea(
      updateDatabase.client,
      makeActor(["AREA_EDIT"]),
      second.id,
      { slug: "duplicate" },
    ),
    "AREA_SLUG_EXISTS",
  );
  assert.equal(updateDatabase.serializedState(), updateBaseline);
});

test("an audit failure rolls back the Area update", async () => {
  const existing = makeArea({ id: "existing", slug: "existing" });
  const database = new FakeDiscoveryAreaDatabase([existing]);
  database.failAudit = true;
  const baseline = database.serializedState();

  await assert.rejects(
    updateDiscoveryArea(
      database.client,
      makeActor(["AREA_EDIT"]),
      existing.id,
      { name: "Changed Name" },
    ),
    /Simulated audit failure/,
  );
  assert.equal(database.serializedState(), baseline);
});

test("mutations acquire the advisory lock and use ReadCommitted retry options", async () => {
  const existing = makeArea({ id: "existing", slug: "existing" });
  const database = new FakeDiscoveryAreaDatabase([existing]);
  database.serializationFailuresRemaining = 1;

  const updated = await updateDiscoveryArea(
    database.client,
    makeActor(["AREA_EDIT"]),
    existing.id,
    { name: "Retried Name" },
  );

  assert.equal(updated.name, "Retried Name");
  assert.equal(database.transactionCount, 2);
  assert.equal(
    database.events.filter((event) => event === "hierarchy-lock").length,
    2,
  );
  assert.equal(
    database.transactionOptions?.isolationLevel,
    Prisma.TransactionIsolationLevel.ReadCommitted,
  );
  assert.equal(database.transactionOptions?.maxWait, 5_000);
  assert.equal(database.transactionOptions?.timeout, 15_000);
  assert.equal(database.auditLogs.length, 1);
});

test("mutations recheck current database permissions after acquiring the lock", async () => {
  const existing = makeArea({ id: "existing", slug: "existing" });
  const database = new FakeDiscoveryAreaDatabase([existing]);
  database.actorPermissions = [];
  const baseline = database.serializedState();

  await expectErrorCode(
    updateDiscoveryArea(
      database.client,
      makeActor(["AREA_EDIT"]),
      existing.id,
      { name: "Should Not Persist" },
    ),
    "NOT_AUTHORIZED",
  );
  assert.equal(database.events[0], "hierarchy-lock");
  assert.equal(database.serializedState(), baseline);
});

test("all Area mutation routes reject cross-origin requests before authentication", async () => {
  const areaId = "17195891-d85f-4322-9d76-3ddb5a80aaf4";
  const crossOriginHeaders = {
    "content-type": "application/json",
    origin: "https://cross-origin.invalid",
  };
  const context = { params: Promise.resolve({ id: areaId }) };

  const responses = await Promise.all([
    createAreaRoute(
      new Request("http://localhost/api/discovery-areas", {
        method: "POST",
        headers: crossOriginHeaders,
        body: JSON.stringify({ name: "Area", slug: "area" }),
      }),
    ),
    updateAreaRoute(
      new Request(`http://localhost/api/discovery-areas/${areaId}`, {
        method: "PATCH",
        headers: crossOriginHeaders,
        body: JSON.stringify({ name: "Changed" }),
      }),
      context,
    ),
    enableAreaRoute(
      new Request(`http://localhost/api/discovery-areas/${areaId}/enable`, {
        method: "POST",
        headers: crossOriginHeaders,
      }),
      context,
    ),
    disableAreaRoute(
      new Request(`http://localhost/api/discovery-areas/${areaId}/disable`, {
        method: "POST",
        headers: crossOriginHeaders,
      }),
      context,
    ),
  ]);

  for (const response of responses) {
    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), {
      error: {
        code: "NOT_AUTHORIZED",
        message: "Request origin is not allowed.",
      },
    });
  }
});
