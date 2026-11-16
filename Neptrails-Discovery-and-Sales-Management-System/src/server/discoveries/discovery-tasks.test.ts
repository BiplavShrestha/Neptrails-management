import assert from "node:assert/strict";
import test from "node:test";

import {
  DiscoveryTaskStatus,
  Prisma,
  type PrismaClient,
} from "@prisma/client";

import * as cancelRoute from "@/app/api/discoveries/[id]/tasks/[taskId]/cancel/route";
import * as completeRoute from "@/app/api/discoveries/[id]/tasks/[taskId]/complete/route";
import * as taskDetailRoute from "@/app/api/discoveries/[id]/tasks/[taskId]/route";
import * as tasksRoute from "@/app/api/discoveries/[id]/tasks/route";
import {
  createDiscoveryTaskRequestSchema,
  updateDiscoveryTaskRequestSchema,
} from "@/app/api/discoveries/engagement-request";
import { AuthError } from "@/server/auth/errors";
import type { AuthUser } from "@/server/auth/types";

import {
  cancelDiscoveryTask,
  completeDiscoveryTask,
  createDiscoveryTask,
  listDiscoveryTasks,
  listTaskAssigneeOptions,
  updateDiscoveryTask,
} from "./discovery-tasks";

const DISCOVERY_ID = "00000000-0000-4000-8000-000000000210";
const TASK_ID = "00000000-0000-4000-8000-000000000211";
const ACTOR_ID = "00000000-0000-4000-8000-000000000212";
const ASSIGNEE_ID = "00000000-0000-4000-8000-000000000213";
const INACTIVE_ID = "00000000-0000-4000-8000-000000000214";
const NOW = new Date("2026-10-06T10:00:00.000Z");
const TASK_PERMISSIONS = [
  "TASK_VIEW",
  "TASK_CREATE",
  "TASK_EDIT",
  "TASK_ASSIGN",
  "TASK_COMPLETE",
  "TASK_CANCEL",
];

type TaskRow = {
  id: string;
  discoveryId: string;
  title: string;
  description: string | null;
  taskType: string | null;
  assignedToId: string | null;
  createdById: string | null;
  dueAt: Date | null;
  status: DiscoveryTaskStatus;
  completedAt: Date | null;
  completionNote: string | null;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
};

class Mutex {
  private tail = Promise.resolve();

  async run<T>(callback: () => Promise<T>): Promise<T> {
    let release!: () => void;
    const prior = this.tail;
    this.tail = new Promise<void>((resolve) => { release = resolve; });
    await prior;
    try { return await callback(); }
    finally { release(); }
  }
}

class FakeTaskDatabase {
  deletedDiscovery = false;
  actorPermissions = [...TASK_PERMISSIONS];
  tasks: TaskRow[] = [];
  audits: Array<Record<string, unknown>> = [];
  lockCount = 0;
  lastListArguments: Record<string, unknown> | undefined;
  lastTransactionOptions: Record<string, unknown> | undefined;
  readonly client: PrismaClient;
  private readonly mutex = new Mutex();

  constructor() {
    const transaction = {
      $executeRaw: async () => { this.lockCount += 1; return 1; },
      discovery: {
        findFirst: async ({ where }: { where: { id: string } }) =>
          where.id === DISCOVERY_ID && !this.deletedDiscovery
            ? { id: DISCOVERY_ID }
            : null,
      },
      user: {
        findUnique: async ({ where }: { where: { id: string } }) => {
          if (where.id === ACTOR_ID) return this.actorRecord();
          if (where.id === ASSIGNEE_ID) return { id: ASSIGNEE_ID, isActive: true };
          if (where.id === INACTIVE_ID) return { id: INACTIVE_ID, isActive: false };
          return null;
        },
        findMany: async () => [
          { id: ACTOR_ID, name: "Task Manager", email: "tasks@example.com" },
          { id: ASSIGNEE_ID, name: "Active User", email: "active@example.com" },
        ],
      },
      discoveryTask: {
        findMany: async (arguments_: Record<string, unknown>) => {
          this.lastListArguments = structuredClone(arguments_);
          return this.tasks
            .filter(({ discoveryId, deletedAt }) => discoveryId === DISCOVERY_ID && deletedAt === null)
            .map((row) => this.enrich(row));
        },
        findFirst: async ({ where }: { where: { id: string; discoveryId: string } }) => {
          const row = this.tasks.find(
            ({ id, discoveryId, deletedAt }) => id === where.id && discoveryId === where.discoveryId && deletedAt === null,
          );
          return row ? this.enrich(row) : null;
        },
        create: async ({ data }: { data: Record<string, unknown> }) => {
          const row: TaskRow = {
            id: TASK_ID,
            discoveryId: data.discoveryId as string,
            title: data.title as string,
            description: (data.description as string | null) ?? null,
            taskType: (data.taskType as string | null) ?? null,
            assignedToId: (data.assignedToId as string | null) ?? null,
            createdById: data.createdById as string,
            dueAt: (data.dueAt as Date | null) ?? null,
            status: DiscoveryTaskStatus.PENDING,
            completedAt: null,
            completionNote: null,
            createdAt: NOW,
            updatedAt: NOW,
            deletedAt: null,
          };
          this.tasks.push(row);
          return this.enrich(row);
        },
        update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          const row = this.tasks.find(({ id }) => id === where.id)!;
          Object.assign(row, data, { updatedAt: NOW });
          return this.enrich(row);
        },
      },
      auditLog: {
        create: async ({ data }: { data: Record<string, unknown> }) => {
          this.audits.push(structuredClone(data));
          return { id: `audit-${this.audits.length}` };
        },
      },
    };

    this.client = {
      ...transaction,
      $transaction: async <T>(
        callback: (tx: typeof transaction) => Promise<T>,
        options?: Record<string, unknown>,
      ) => this.mutex.run(async () => {
        this.lastTransactionOptions = options;
        const snapshot = structuredClone({ tasks: this.tasks, audits: this.audits });
        try { return await callback(transaction); }
        catch (error) {
          this.tasks = snapshot.tasks;
          this.audits = snapshot.audits;
          throw error;
        }
      }),
    } as unknown as PrismaClient;
  }

  addTask(overrides: Partial<TaskRow> = {}) {
    const row: TaskRow = {
      id: TASK_ID,
      discoveryId: DISCOVERY_ID,
      title: "Call property owner",
      description: "Long private task description",
      taskType: "Follow Up",
      assignedToId: null,
      createdById: ACTOR_ID,
      dueAt: null,
      status: DiscoveryTaskStatus.PENDING,
      completedAt: null,
      completionNote: null,
      createdAt: NOW,
      updatedAt: NOW,
      deletedAt: null,
      ...overrides,
    };
    this.tasks.push(row);
    return row;
  }

  private enrich(row: TaskRow) {
    return structuredClone({
      id: row.id,
      discoveryId: row.discoveryId,
      title: row.title,
      description: row.description,
      taskType: row.taskType,
      assignedToId: row.assignedToId,
      assignedTo: row.assignedToId === ASSIGNEE_ID
        ? { id: ASSIGNEE_ID, name: "Active User", email: "active@example.com" }
        : row.assignedToId === INACTIVE_ID
          ? { id: INACTIVE_ID, name: "Inactive User", email: "inactive@example.com" }
          : null,
      createdBy: row.createdById ? { id: ACTOR_ID, name: "Task Manager" } : null,
      dueAt: row.dueAt,
      status: row.status,
      completedAt: row.completedAt,
      completionNote: row.completionNote,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    });
  }

  private actorRecord() {
    return {
      id: ACTOR_ID,
      name: "Task Manager",
      email: "tasks@example.com",
      phone: null,
      isActive: true,
      mustChangePassword: false,
      userRoles: [
        {
          role: {
            id: "role-task",
            name: "TASK_MANAGER",
            isActive: true,
            rolePermissions: this.actorPermissions.map((key) => ({ permission: { key } })),
          },
        },
      ],
    };
  }
}

function actor(permissions = [...TASK_PERMISSIONS]): AuthUser {
  return {
    id: ACTOR_ID,
    name: "Task Manager",
    email: "tasks@example.com",
    phone: null,
    isActive: true,
    mustChangePassword: false,
    roles: [],
    permissions,
  };
}

async function expectAuthError(promise: Promise<unknown>, code: AuthError["code"]) {
  await assert.rejects(
    promise,
    (error: unknown) => error instanceof AuthError && error.code === code,
  );
}

test("Task operations enforce their six exact permissions", async (context) => {
  const database = new FakeTaskDatabase(); database.addTask();
  await context.test("view", () => expectAuthError(listDiscoveryTasks(database.client, actor([]), DISCOVERY_ID), "NOT_AUTHORIZED"));
  await context.test("create", () => expectAuthError(createDiscoveryTask(database.client, actor(["TASK_VIEW"]), DISCOVERY_ID, { title: "Follow up" }), "NOT_AUTHORIZED"));
  await context.test("edit", () => expectAuthError(updateDiscoveryTask(database.client, actor(["TASK_VIEW"]), DISCOVERY_ID, TASK_ID, { title: "Changed" }), "NOT_AUTHORIZED"));
  await context.test("assign", () => expectAuthError(createDiscoveryTask(database.client, actor(["TASK_CREATE"]), DISCOVERY_ID, { title: "Assigned", assignedToId: ASSIGNEE_ID }), "NOT_AUTHORIZED"));
  await context.test("complete", () => expectAuthError(completeDiscoveryTask(database.client, actor(["TASK_VIEW"]), DISCOVERY_ID, TASK_ID), "NOT_AUTHORIZED"));
  await context.test("cancel", () => expectAuthError(cancelDiscoveryTask(database.client, actor(["TASK_VIEW"]), DISCOVERY_ID, TASK_ID), "NOT_AUTHORIZED"));
});

test("Task list excludes deleted rows and computes overdue without a stored status", async () => {
  const database = new FakeTaskDatabase();
  database.addTask({ id: "overdue", dueAt: new Date("2026-10-06T09:00:00Z") });
  database.addTask({ id: "future", dueAt: new Date("2026-10-06T11:00:00Z") });
  database.addTask({ id: "completed", dueAt: new Date("2026-10-06T09:00:00Z"), status: DiscoveryTaskStatus.COMPLETED, completedAt: NOW });
  database.addTask({ id: "deleted", deletedAt: NOW });
  const tasks = await listDiscoveryTasks(database.client, actor(), DISCOVERY_ID, NOW);
  assert.deepEqual(tasks.map(({ id, isOverdue }) => [id, isOverdue]), [
    ["overdue", true], ["future", false], ["completed", false],
  ]);
  assert.deepEqual(database.lastListArguments!.where, { discoveryId: DISCOVERY_ID, deletedAt: null });
  assert.equal(tasks.some(({ id }) => id === "deleted"), false);
});

test("unassigned and assigned Task creation validate assignees and audit bounded values", async (context) => {
  const unassignedDb = new FakeTaskDatabase();
  const unassigned = await createDiscoveryTask(unassignedDb.client, actor(["TASK_CREATE"]), DISCOVERY_ID, { title: "  Follow up  ", description: "private description", dueAt: "2026-10-07T10:00:00.000Z" }, NOW);
  assert.equal(unassigned.title, "Follow up"); assert.equal(unassigned.assignedToId, null);
  assert.equal(unassigned.status, DiscoveryTaskStatus.PENDING);
  assert.equal(unassignedDb.audits[0]!.action, "DISCOVERY_TASK_CREATED");
  assert.equal(JSON.stringify(unassignedDb.audits[0]).includes("private description"), false);

  const assignedDb = new FakeTaskDatabase();
  const assigned = await createDiscoveryTask(assignedDb.client, actor(), DISCOVERY_ID, { title: "Assigned", assignedToId: ASSIGNEE_ID }, NOW);
  assert.equal(assigned.assignedTo?.email, "active@example.com");

  await context.test("inactive assignee", () => expectAuthError(createDiscoveryTask(new FakeTaskDatabase().client, actor(), DISCOVERY_ID, { title: "Assigned", assignedToId: INACTIVE_ID }), "TASK_ASSIGNEE_INACTIVE"));
  await context.test("missing assignee", () => expectAuthError(createDiscoveryTask(new FakeTaskDatabase().client, actor(), DISCOVERY_ID, { title: "Assigned", assignedToId: "00000000-0000-4000-8000-000000000299" }), "TASK_ASSIGNEE_NOT_FOUND"));
});

test("assignee options require TASK_ASSIGN and return only safe active fields", async () => {
  const database = new FakeTaskDatabase();
  await expectAuthError(listTaskAssigneeOptions(database.client, actor([])), "NOT_AUTHORIZED");
  const users = await listTaskAssigneeOptions(database.client, actor(["TASK_ASSIGN"]));
  assert.deepEqual(users.map((user) => Object.keys(user).sort()), [
    ["email", "id", "name"], ["email", "id", "name"],
  ]);
  assert.equal(users.some(({ id }) => id === INACTIVE_ID), false);
});

test("pending Task edit separates assignment permission and uses a single clear audit", async () => {
  const database = new FakeTaskDatabase(); database.addTask();
  const edited = await updateDiscoveryTask(database.client, actor(["TASK_EDIT"]), DISCOVERY_ID, TASK_ID, { title: "  Updated title ", dueAt: "2026-10-08T10:00:00.000Z" }, NOW);
  assert.equal(edited.title, "Updated title");
  assert.equal(database.audits[0]!.action, "DISCOVERY_TASK_UPDATED");

  await expectAuthError(updateDiscoveryTask(database.client, actor(["TASK_EDIT"]), DISCOVERY_ID, TASK_ID, { assignedToId: ASSIGNEE_ID }), "NOT_AUTHORIZED");
  const assigned = await updateDiscoveryTask(database.client, actor(), DISCOVERY_ID, TASK_ID, { assignedToId: ASSIGNEE_ID }, NOW);
  assert.equal(assigned.assignedToId, ASSIGNEE_ID);
  assert.equal(database.audits.at(-1)!.action, "DISCOVERY_TASK_ASSIGNED");
});

test("generic Task edit schemas reject terminal, security, and deletion fields", () => {
  for (const field of ["status", "completedAt", "completionNote", "createdById", "deletedAt", "deletedById", "purgeAfter"] as const) {
    assert.equal(createDiscoveryTaskRequestSchema.safeParse({ title: "Task", [field]: "value" }).success, false);
    assert.equal(updateDiscoveryTaskRequestSchema.safeParse({ title: "Task", [field]: "value" }).success, false);
  }
});

test("Task completion sets completedAt and cancellation never masquerades as completion", async () => {
  const completedDb = new FakeTaskDatabase(); completedDb.addTask();
  const completed = await completeDiscoveryTask(completedDb.client, actor(), DISCOVERY_ID, TASK_ID, { completionNote: "  Done safely  " }, NOW);
  assert.equal(completed.status, DiscoveryTaskStatus.COMPLETED);
  assert.equal(completed.completedAt?.toISOString(), NOW.toISOString());
  assert.equal(completed.completionNote, "Done safely");
  assert.equal(completedDb.audits[0]!.action, "DISCOVERY_TASK_COMPLETED");
  assert.equal(JSON.stringify(completedDb.audits[0]).includes("Done safely"), false);
  await expectAuthError(completeDiscoveryTask(completedDb.client, actor(), DISCOVERY_ID, TASK_ID), "TASK_ALREADY_COMPLETED");

  const cancelledDb = new FakeTaskDatabase(); cancelledDb.addTask();
  const cancelled = await cancelDiscoveryTask(cancelledDb.client, actor(), DISCOVERY_ID, TASK_ID, NOW);
  assert.equal(cancelled.status, DiscoveryTaskStatus.CANCELLED);
  assert.equal(cancelled.completedAt, null);
  assert.equal(cancelled.completionNote, null);
  assert.equal(cancelledDb.audits[0]!.action, "DISCOVERY_TASK_CANCELLED");
  await expectAuthError(cancelDiscoveryTask(cancelledDb.client, actor(), DISCOVERY_ID, TASK_ID), "TASK_ALREADY_CANCELLED");
});

test("terminal Task transitions serialize so concurrent complete/cancel cannot both succeed", async () => {
  const database = new FakeTaskDatabase(); database.addTask();
  const results = await Promise.allSettled([
    completeDiscoveryTask(database.client, actor(), DISCOVERY_ID, TASK_ID, {}, NOW),
    cancelDiscoveryTask(database.client, actor(), DISCOVERY_ID, TASK_ID, NOW),
  ]);
  assert.equal(results.filter(({ status }) => status === "fulfilled").length, 1);
  assert.equal(results.filter(({ status }) => status === "rejected").length, 1);
  assert.equal(database.audits.length, 1);
  assert.equal(database.lockCount, 4);
  assert.equal(database.lastTransactionOptions?.isolationLevel, Prisma.TransactionIsolationLevel.ReadCommitted);
});

test("completed/cancelled and deleted Tasks cannot be generically edited", async (context) => {
  const completed = new FakeTaskDatabase(); completed.addTask({ status: DiscoveryTaskStatus.COMPLETED, completedAt: NOW });
  await context.test("completed", () => expectAuthError(updateDiscoveryTask(completed.client, actor(), DISCOVERY_ID, TASK_ID, { title: "Rewrite" }), "TASK_NOT_PENDING"));
  const deleted = new FakeTaskDatabase(); deleted.addTask({ deletedAt: NOW });
  await context.test("deleted", () => expectAuthError(updateDiscoveryTask(deleted.client, actor(), DISCOVERY_ID, TASK_ID, { title: "Rewrite" }), "TASK_NOT_FOUND"));
});

test("deleted Discoveries reject Task list and mutations", async () => {
  const database = new FakeTaskDatabase(); database.addTask(); database.deletedDiscovery = true;
  await expectAuthError(listDiscoveryTasks(database.client, actor(), DISCOVERY_ID), "DISCOVERY_NOT_FOUND");
  await expectAuthError(createDiscoveryTask(database.client, actor(), DISCOVERY_ID, { title: "Task" }), "DISCOVERY_NOT_FOUND");
  await expectAuthError(completeDiscoveryTask(database.client, actor(), DISCOVERY_ID, TASK_ID), "DISCOVERY_NOT_FOUND");
});

test("Task mutation routes enforce origin and expose no delete/reopen handlers", async () => {
  assert.equal("DELETE" in tasksRoute, false); assert.equal("DELETE" in taskDetailRoute, false);
  assert.equal("DELETE" in completeRoute, false); assert.equal("DELETE" in cancelRoute, false);
  assert.equal("PATCH" in completeRoute, false); assert.equal("PATCH" in cancelRoute, false);
  const makeRequest = (path: string, method: string) => new Request(`http://localhost:3000${path}`, { method, headers: { origin: "https://attacker.example" } });
  const context = { params: Promise.resolve({ id: DISCOVERY_ID, taskId: TASK_ID }) };
  const create = await tasksRoute.POST(makeRequest(`/api/discoveries/${DISCOVERY_ID}/tasks`, "POST"), { params: Promise.resolve({ id: DISCOVERY_ID }) });
  const edit = await taskDetailRoute.PATCH(makeRequest(`/api/discoveries/${DISCOVERY_ID}/tasks/${TASK_ID}`, "PATCH"), context);
  const complete = await completeRoute.POST(makeRequest(`/api/discoveries/${DISCOVERY_ID}/tasks/${TASK_ID}/complete`, "POST"), context);
  const cancel = await cancelRoute.POST(makeRequest(`/api/discoveries/${DISCOVERY_ID}/tasks/${TASK_ID}/cancel`, "POST"), context);
  assert.deepEqual([create.status, edit.status, complete.status, cancel.status], [403, 403, 403, 403]);
});
