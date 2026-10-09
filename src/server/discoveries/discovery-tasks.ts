import {
  DiscoveryTaskStatus,
  Prisma,
  type PrismaClient,
} from "@prisma/client";

import { AUTH_TRANSACTION_ATTEMPTS } from "@/server/auth/config";
import {
  assertPasswordChangeState,
  assertPermission,
} from "@/server/auth/current-user";
import { AuthError } from "@/server/auth/errors";
import { authUserSelect, toAuthUser } from "@/server/auth/permissions";
import type { AuthUser } from "@/server/auth/types";
import { acquireDiscoveryLifecycleLock } from "@/server/deletion/lifecycle-lock";

const MAX_TITLE_LENGTH = 500;
const MAX_TASK_TYPE_LENGTH = 200;
const MAX_LONG_TEXT_LENGTH = 20_000;
const ISO_DATE_TIME_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/;

const taskSelect = Prisma.validator<Prisma.DiscoveryTaskSelect>()({
  id: true,
  discoveryId: true,
  title: true,
  description: true,
  taskType: true,
  assignedToId: true,
  assignedTo: { select: { id: true, name: true, email: true } },
  createdBy: { select: { id: true, name: true } },
  dueAt: true,
  status: true,
  completedAt: true,
  completionNote: true,
  createdAt: true,
  updatedAt: true,
});

type TaskRecord = Prisma.DiscoveryTaskGetPayload<{
  select: typeof taskSelect;
}>;

export type ManagedDiscoveryTask = TaskRecord & { isOverdue: boolean };

export type CreateDiscoveryTaskInput = {
  title: string;
  description?: string | null;
  taskType?: string | null;
  assignedToId?: string | null;
  dueAt?: string | null;
};

export type UpdateDiscoveryTaskInput = Partial<CreateDiscoveryTaskInput>;

export type CompleteDiscoveryTaskInput = {
  completionNote?: string | null;
};

export type TaskAssigneeOption = {
  id: string;
  name: string;
  email: string;
};

type NormalizedTaskInput = {
  title?: string;
  description?: string | null;
  taskType?: string | null;
  assignedToId?: string | null;
  dueAt?: Date | null;
};

export async function listDiscoveryTasks(
  client: PrismaClient,
  actor: AuthUser,
  discoveryId: string,
  now = new Date(),
): Promise<ManagedDiscoveryTask[]> {
  authorize(actor, "TASK_VIEW");
  await requireActiveDiscovery(client, discoveryId);
  const tasks = await client.discoveryTask.findMany({
    where: { discoveryId, deletedAt: null },
    select: taskSelect,
    orderBy: [
      { dueAt: { sort: "asc", nulls: "last" } },
      { createdAt: "desc" },
      { id: "asc" },
    ],
  });
  return tasks.map((task) => toManagedTask(task, now));
}

export async function listTaskAssigneeOptions(
  client: PrismaClient,
  actor: AuthUser,
): Promise<TaskAssigneeOption[]> {
  authorize(actor, "TASK_ASSIGN");
  return client.user.findMany({
    where: { isActive: true },
    select: { id: true, name: true, email: true },
    orderBy: [{ name: "asc" }, { email: "asc" }, { id: "asc" }],
  });
}

export async function createDiscoveryTask(
  client: PrismaClient,
  actor: AuthUser,
  discoveryId: string,
  input: CreateDiscoveryTaskInput,
  now = new Date(),
): Promise<ManagedDiscoveryTask> {
  authorize(actor, "TASK_CREATE");
  if (input.assignedToId) authorize(actor, "TASK_ASSIGN");
  const data = normalizeTaskInput(input);

  return runSerializableTransaction(client, async (transaction) => {
    await acquireDiscoveryLifecycleLock(transaction, discoveryId);
    await assertActorStillAuthorized(transaction, actor.id, "TASK_CREATE");
    await requireActiveDiscovery(transaction, discoveryId);
    if (data.assignedToId) {
      await assertActorStillAuthorized(transaction, actor.id, "TASK_ASSIGN");
      await requireActiveAssignee(transaction, data.assignedToId);
    }
    const task = await transaction.discoveryTask.create({
      data: {
        discoveryId,
        title: data.title!,
        description: data.description,
        taskType: data.taskType,
        assignedToId: data.assignedToId,
        dueAt: data.dueAt,
        createdById: actor.id,
      },
      select: taskSelect,
    });
    await createTaskAudit(
      transaction,
      actor.id,
      "DISCOVERY_TASK_CREATED",
      task,
      null,
      Object.keys(input).sort(),
    );
    return toManagedTask(task, now);
  });
}

export async function updateDiscoveryTask(
  client: PrismaClient,
  actor: AuthUser,
  discoveryId: string,
  taskId: string,
  input: UpdateDiscoveryTaskInput,
  now = new Date(),
): Promise<ManagedDiscoveryTask> {
  authorize(actor, "TASK_EDIT");
  if (Object.keys(input).length === 0) {
    throw validationError("No Discovery Task changes were supplied.");
  }
  const data = normalizeTaskInput(input, true);

  return runTaskLockedTransaction(client, discoveryId, taskId, async (transaction) => {
    await assertActorStillAuthorized(transaction, actor.id, "TASK_EDIT");
    await requireActiveDiscovery(transaction, discoveryId);
    const existing = await findTask(transaction, discoveryId, taskId);
    requirePendingTask(existing);

    const assignmentChanged =
      hasOwn(input, "assignedToId") &&
      data.assignedToId !== existing.assignedToId;
    if (assignmentChanged) {
      authorize(actor, "TASK_ASSIGN");
      await assertActorStillAuthorized(transaction, actor.id, "TASK_ASSIGN");
      if (data.assignedToId) {
        await requireActiveAssignee(transaction, data.assignedToId);
      }
    }

    const updated = await transaction.discoveryTask.update({
      where: { id: existing.id },
      data,
      select: taskSelect,
    });
    await createTaskAudit(
      transaction,
      actor.id,
      assignmentChanged
        ? "DISCOVERY_TASK_ASSIGNED"
        : "DISCOVERY_TASK_UPDATED",
      updated,
      existing,
      Object.keys(input).sort(),
    );
    return toManagedTask(updated, now);
  });
}

export async function completeDiscoveryTask(
  client: PrismaClient,
  actor: AuthUser,
  discoveryId: string,
  taskId: string,
  input: CompleteDiscoveryTaskInput = {},
  now = new Date(),
): Promise<ManagedDiscoveryTask> {
  authorize(actor, "TASK_COMPLETE");
  const completionNote = normalizeOptionalText(
    input.completionNote,
    MAX_LONG_TEXT_LENGTH,
    "Completion Note",
  );

  return runTaskLockedTransaction(client, discoveryId, taskId, async (transaction) => {
    await assertActorStillAuthorized(transaction, actor.id, "TASK_COMPLETE");
    await requireActiveDiscovery(transaction, discoveryId);
    const existing = await findTask(transaction, discoveryId, taskId);
    if (existing.status === DiscoveryTaskStatus.COMPLETED) {
      throw new AuthError(
        "TASK_ALREADY_COMPLETED",
        "Discovery Task is already completed.",
        409,
      );
    }
    if (existing.status !== DiscoveryTaskStatus.PENDING) {
      throw taskNotPendingError();
    }
    const updated = await transaction.discoveryTask.update({
      where: { id: existing.id },
      data: {
        status: DiscoveryTaskStatus.COMPLETED,
        completedAt: now,
        completionNote,
      },
      select: taskSelect,
    });
    await createTaskAudit(
      transaction,
      actor.id,
      "DISCOVERY_TASK_COMPLETED",
      updated,
      existing,
      ["status", "completedAt", "completionNote"],
    );
    return toManagedTask(updated, now);
  });
}

export async function cancelDiscoveryTask(
  client: PrismaClient,
  actor: AuthUser,
  discoveryId: string,
  taskId: string,
  now = new Date(),
): Promise<ManagedDiscoveryTask> {
  authorize(actor, "TASK_CANCEL");

  return runTaskLockedTransaction(client, discoveryId, taskId, async (transaction) => {
    await assertActorStillAuthorized(transaction, actor.id, "TASK_CANCEL");
    await requireActiveDiscovery(transaction, discoveryId);
    const existing = await findTask(transaction, discoveryId, taskId);
    if (existing.status === DiscoveryTaskStatus.CANCELLED) {
      throw new AuthError(
        "TASK_ALREADY_CANCELLED",
        "Discovery Task is already cancelled.",
        409,
      );
    }
    if (existing.status !== DiscoveryTaskStatus.PENDING) {
      throw taskNotPendingError();
    }
    const updated = await transaction.discoveryTask.update({
      where: { id: existing.id },
      data: {
        status: DiscoveryTaskStatus.CANCELLED,
        completedAt: null,
        completionNote: null,
      },
      select: taskSelect,
    });
    await createTaskAudit(
      transaction,
      actor.id,
      "DISCOVERY_TASK_CANCELLED",
      updated,
      existing,
      ["status"],
    );
    return toManagedTask(updated, now);
  });
}

function normalizeTaskInput(
  input: UpdateDiscoveryTaskInput,
  partial = false,
): NormalizedTaskInput {
  const output: NormalizedTaskInput = {};
  if (!partial || hasOwn(input, "title")) {
    output.title = normalizeRequiredText(input.title, MAX_TITLE_LENGTH, "Title");
  }
  if (!partial || hasOwn(input, "description")) {
    output.description = normalizeOptionalText(
      input.description,
      MAX_LONG_TEXT_LENGTH,
      "Description",
    );
  }
  if (!partial || hasOwn(input, "taskType")) {
    output.taskType = normalizeOptionalText(
      input.taskType,
      MAX_TASK_TYPE_LENGTH,
      "Task Type",
    );
  }
  if (!partial || hasOwn(input, "assignedToId")) {
    output.assignedToId = input.assignedToId ?? null;
  }
  if (!partial || hasOwn(input, "dueAt")) {
    output.dueAt = normalizeOptionalDate(input.dueAt, "Due At");
  }
  return output;
}

function toManagedTask(task: TaskRecord, now: Date): ManagedDiscoveryTask {
  return {
    ...task,
    isOverdue:
      task.status === DiscoveryTaskStatus.PENDING &&
      task.dueAt !== null &&
      task.dueAt.getTime() < now.getTime(),
  };
}

async function findTask(
  transaction: Prisma.TransactionClient,
  discoveryId: string,
  taskId: string,
): Promise<TaskRecord> {
  const task = await transaction.discoveryTask.findFirst({
    where: { id: taskId, discoveryId, deletedAt: null },
    select: taskSelect,
  });
  if (!task) {
    throw new AuthError(
      "TASK_NOT_FOUND",
      "Discovery Task was not found.",
      404,
    );
  }
  return task;
}

async function requireActiveAssignee(
  transaction: Prisma.TransactionClient,
  userId: string,
): Promise<void> {
  const user = await transaction.user.findUnique({
    where: { id: userId },
    select: { id: true, isActive: true },
  });
  if (!user) {
    throw new AuthError(
      "TASK_ASSIGNEE_NOT_FOUND",
      "Selected Task assignee was not found.",
      404,
    );
  }
  if (!user.isActive) {
    throw new AuthError(
      "TASK_ASSIGNEE_INACTIVE",
      "Selected Task assignee is inactive.",
      409,
    );
  }
}

async function createTaskAudit(
  transaction: Prisma.TransactionClient,
  actorId: string,
  action: string,
  task: TaskRecord,
  oldTask: TaskRecord | null,
  changedFields: string[],
): Promise<void> {
  await transaction.auditLog.create({
    data: {
      actorId,
      action,
      entityType: "DiscoveryTask",
      entityId: task.id,
      entityLabel: task.title,
      ...(oldTask ? { oldValue: toTaskAuditValue(oldTask) } : {}),
      newValue: toTaskAuditValue(task),
      metadata: {
        source: "discovery-task-management",
        discoveryId: task.discoveryId,
        changedFields,
      },
    },
    select: { id: true },
  });
}

function toTaskAuditValue(task: TaskRecord) {
  return {
    title: task.title,
    taskType: task.taskType,
    assignedToId: task.assignedToId,
    dueAt: task.dueAt?.toISOString() ?? null,
    status: task.status,
    completedAt: task.completedAt?.toISOString() ?? null,
    hasDescription: Boolean(task.description),
    hasCompletionNote: Boolean(task.completionNote),
  };
}

async function acquireTaskLock(
  transaction: Prisma.TransactionClient,
  taskId: string,
): Promise<void> {
  await transaction.$executeRaw`
    SELECT pg_advisory_xact_lock(
      hashtextextended(${`discovery-task:${taskId}`}, 0)
    )
  `;
}

async function runTaskLockedTransaction<T>(
  client: PrismaClient,
  discoveryId: string,
  taskId: string,
  callback: (transaction: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  return client.$transaction(
    async (transaction) => {
      await acquireDiscoveryLifecycleLock(transaction, discoveryId);
      await acquireTaskLock(transaction, taskId);
      return callback(transaction);
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      maxWait: 5_000,
      timeout: 15_000,
    },
  );
}

async function runSerializableTransaction<T>(
  client: PrismaClient,
  callback: (transaction: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  for (let attempt = 1; attempt <= AUTH_TRANSACTION_ATTEMPTS; attempt += 1) {
    try {
      return await client.$transaction(callback, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        maxWait: 5_000,
        timeout: 15_000,
      });
    } catch (error) {
      if (error instanceof AuthError) throw error;
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2034" &&
        attempt < AUTH_TRANSACTION_ATTEMPTS
      ) continue;
      throw error;
    }
  }
  throw new Error("Unreachable transaction retry state.");
}

async function requireActiveDiscovery(
  client: Pick<PrismaClient, "discovery">,
  discoveryId: string,
): Promise<void> {
  const discovery = await client.discovery.findFirst({
    where: { id: discoveryId, deletedAt: null },
    select: { id: true },
  });
  if (!discovery) {
    throw new AuthError("DISCOVERY_NOT_FOUND", "Discovery was not found.", 404);
  }
}

function requirePendingTask(task: TaskRecord): void {
  if (task.status !== DiscoveryTaskStatus.PENDING) throw taskNotPendingError();
}

function normalizeRequiredText(
  value: string | null | undefined,
  maximum: number,
  label: string,
): string {
  const normalized = value?.trim() ?? "";
  if (!normalized || normalized.length > maximum) {
    throw validationError(
      `${label} is required and must be ${maximum} characters or fewer.`,
    );
  }
  return normalized;
}

function normalizeOptionalText(
  value: string | null | undefined,
  maximum: number,
  label: string,
): string | null {
  const normalized = value?.trim() ?? "";
  if (normalized.length > maximum) {
    throw validationError(`${label} must be ${maximum} characters or fewer.`);
  }
  return normalized || null;
}

function normalizeOptionalDate(
  value: string | null | undefined,
  label: string,
): Date | null {
  const normalized = value?.trim() ?? "";
  if (!normalized) return null;
  if (!ISO_DATE_TIME_PATTERN.test(normalized)) {
    throw validationError(`${label} must be a valid ISO date and time.`);
  }
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) {
    throw validationError(`${label} must be a valid ISO date and time.`);
  }
  return date;
}

function authorize(actor: AuthUser, permission: string): void {
  assertPasswordChangeState(actor);
  assertPermission(actor, permission);
}

async function assertActorStillAuthorized(
  transaction: Prisma.TransactionClient,
  actorId: string,
  permission: string,
): Promise<void> {
  const record = await transaction.user.findUnique({
    where: { id: actorId },
    select: authUserSelect,
  });
  if (!record?.isActive) {
    throw new AuthError("NOT_AUTHENTICATED", "Authentication is required.", 401);
  }
  authorize(toAuthUser(record), permission);
}

function hasOwn(value: object, key: PropertyKey): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function validationError(message: string): AuthError {
  return new AuthError("VALIDATION_ERROR", message, 400);
}

function taskNotPendingError(): AuthError {
  return new AuthError(
    "TASK_NOT_PENDING",
    "Only pending Discovery Tasks can be changed.",
    409,
  );
}
