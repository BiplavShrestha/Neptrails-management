import { randomUUID } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import { z } from "zod";

import {
  defaultStageQuestions, isCurrentGuideStage, MAX_STAGE_QUESTIONS, stageGuideCommandSchema, stageSchema,
  type GuideStage, type StageGuideResponse,
} from "@/lib/discovery-stage-guide";
import { DELETE_RECOVERY_DAYS, DELETE_UNDO_SECONDS } from "@/server/auth/config";
import { assertPasswordChangeState, assertPermission } from "@/server/auth/current-user";
import { AuthError } from "@/server/auth/errors";
import { authUserSelect, toAuthUser } from "@/server/auth/permissions";
import type { AuthUser } from "@/server/auth/types";

const storedQuestionsSchema = z.array(z.object({
  id: z.string(), text: z.string(),
  deletion: z.object({ deletedById: z.string(), undoUntil: z.string().datetime(), recoverUntil: z.string().datetime() }).nullable(),
}));
type StoredQuestion = z.infer<typeof storedQuestionsSchema>[number];
type GuideRow = { questions: Prisma.JsonValue; version: number } | null;

function authorize(actor: AuthUser, edit = false) {
  if (!actor.isActive) throw new AuthError("NOT_AUTHENTICATED", "Authentication is required.", 401);
  assertPasswordChangeState(actor);
  assertPermission(actor, "DISCOVERY_VIEW");
  if (edit) assertPermission(actor, "DISCOVERY_EDIT");
}

function parseStage(value: unknown): GuideStage {
  const result = stageSchema.safeParse(value);
  if (!result.success) throw new AuthError("VALIDATION_ERROR", "Choose an existing workflow stage.", 400);
  return result.data;
}

function readQuestions(row: GuideRow, stage: GuideStage): StoredQuestion[] {
  return row ? storedQuestionsSchema.parse(row.questions)
    : defaultStageQuestions(stage).map((question) => ({ ...question, deletion: null }));
}

function canRestore(question: StoredQuestion, actor: AuthUser, now: Date): boolean {
  const deletion = question.deletion;
  return !!deletion && new Date(deletion.recoverUntil) > now && (
    (deletion.deletedById === actor.id && new Date(deletion.undoUntil) > now) ||
    actor.permissions.includes("DELETED_ITEMS_RESTORE")
  );
}

function response(stage: GuideStage, row: GuideRow, actor: AuthUser, now: Date): StageGuideResponse {
  const questions = readQuestions(row, stage);
  const canEdit = isCurrentGuideStage(stage) && actor.permissions.includes("DISCOVERY_EDIT");
  return {
    stage, version: row?.version ?? 0, canEdit,
    questions: questions.filter((q) => !q.deletion).map(({ id, text }) => ({ id, text })),
    deletedQuestions: actor.permissions.includes("DISCOVERY_EDIT") ? questions.filter((q) => q.deletion && new Date(q.deletion.recoverUntil) > now).map((q) => ({
      id: q.id, text: q.text, undoUntil: q.deletion!.undoUntil, recoverUntil: q.deletion!.recoverUntil,
      canRestore: canRestore(q, actor, now),
    })) : [],
  };
}

export async function getStageGuide(client: PrismaClient, actor: AuthUser, stageValue: unknown, now = new Date()): Promise<StageGuideResponse> {
  authorize(actor);
  const stage = parseStage(stageValue);
  const row = await client.discoveryStageGuide.findUnique({ where: { status: stage } });
  return response(stage, row, actor, now);
}

export async function changeStageGuide(client: PrismaClient, actor: AuthUser, stageValue: unknown, input: unknown, now = new Date()): Promise<StageGuideResponse> {
  authorize(actor, true);
  const stage = parseStage(stageValue);
  const parsed = stageGuideCommandSchema.safeParse(input);
  if (!parsed.success) throw new AuthError("VALIDATION_ERROR", "Enter a question of 1–1,000 characters and a valid guide version.", 400);
  const command = parsed.data;
  if (!isCurrentGuideStage(stage) && command.action !== "restore") {
    throw new AuthError("VALIDATION_ERROR", "Historical guides are read-only. Deleted questions may still be restored within their recovery window.", 400);
  }

  return client.$transaction(async (transaction) => {
    // Serialize changes even before the first guide row exists. ReadCommitted
    // ensures waiters read the preceding committed version after this lock.
    await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`discovery-stage-guide:${stage}`}, 0))`;
    const user = await transaction.user.findUnique({ where: { id: actor.id }, select: authUserSelect });
    if (!user?.isActive) throw new AuthError("NOT_AUTHENTICATED", "Authentication is required.", 401);
    const currentActor = toAuthUser(user);
    authorize(currentActor, true);
    const row = await transaction.discoveryStageGuide.findUnique({ where: { status: stage } });
    if ((row?.version ?? 0) !== command.expectedVersion) {
      throw new AuthError("STAGE_GUIDE_CHANGED", "These shared questions changed. Reload the guide before saving again.", 409);
    }
    const questions = readQuestions(row, stage);
    let question = command.action === "add" ? undefined : questions.find((q) => q.id === command.id);
    const oldText = question?.text ?? null;
    if (command.action !== "add" && (!question || (command.action !== "restore" && question.deletion))) {
      throw new AuthError("STAGE_QUESTION_NOT_FOUND", "This question is no longer available.", 404);
    }
    if ((command.action === "add" || command.action === "restore") && questions.filter((q) => !q.deletion).length >= MAX_STAGE_QUESTIONS) {
      throw new AuthError("VALIDATION_ERROR", "A stage can contain up to 50 active questions.", 400);
    }
    switch (command.action) {
      case "add":
        question = { id: randomUUID(), text: command.text, deletion: null };
        questions.push(question);
        break;
      case "edit": question!.text = command.text; break;
      case "delete":
        question!.deletion = {
          deletedById: currentActor.id,
          undoUntil: new Date(now.getTime() + DELETE_UNDO_SECONDS * 1_000).toISOString(),
          recoverUntil: new Date(now.getTime() + DELETE_RECOVERY_DAYS * 86_400_000).toISOString(),
        };
        break;
      case "restore":
        if (!question!.deletion) throw new AuthError("RESTORE_CONFLICT", "This question has already been restored.", 409);
        if (new Date(question!.deletion.recoverUntil) <= now) throw new AuthError("RECOVERY_WINDOW_EXPIRED", "The question recovery period has ended.", 409);
        if (!canRestore(question!, currentActor, now)) throw new AuthError("RESTORE_NOT_ALLOWED", "Recovery permission is required after Undo expires.", 403);
        question!.deletion = null;
        break;
    }
    const saved = await transaction.discoveryStageGuide.upsert({
      where: { status: stage },
      create: { status: stage, questions, version: 1 },
      update: { questions, version: { increment: 1 } },
    });
    const actions = { add: "ADDED", edit: "UPDATED", delete: "DELETED", restore: "RESTORED" } as const;
    await transaction.auditLog.create({ data: {
      actorId: currentActor.id, action: `DISCOVERY_STAGE_QUESTION_${actions[command.action]}`,
      entityType: "DiscoveryStageGuide", entityId: stage, entityLabel: `${stage} shared questions`,
      oldValue: { text: oldText }, newValue: { text: question!.text },
      metadata: { stage, questionId: question!.id, version: saved.version, sharedAcrossDiscoveries: true },
    } });
    return response(stage, saved, currentActor, now);
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, maxWait: 5_000, timeout: 15_000 });
}
