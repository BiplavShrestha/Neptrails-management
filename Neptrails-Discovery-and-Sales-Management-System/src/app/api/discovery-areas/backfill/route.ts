import { z } from "zod";

import { prisma } from "@/lib/db/prisma";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { requireSameOrigin } from "@/server/auth/origin";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import { AuthError } from "@/server/auth/errors";
import { getAreaBackfillOverview, setAreaBackfillStatus, startAreaBackfill } from "@/server/discovery/area-backfill";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), expectedCount: z.number().int().min(0).max(2_000_000), confirmation: z.string().max(100) }).strict(),
  z.object({ action: z.enum(["pause", "resume"]), reason: z.string().max(2_000) }).strict(),
]);

export async function GET(request: Request) {
  try {
    const actor = await getAuthenticatedRequestUser(request, prisma);
    return noStoreJson(await getAreaBackfillOverview(prisma, actor));
  } catch (error) { return authErrorResponse(error); }
}

export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const parsed = schema.safeParse(await readJson(request));
    if (!parsed.success) throw new AuthError("VALIDATION_ERROR", "Enter valid one-time backfill controls.", 400);
    const result = parsed.data.action === "start"
      ? await startAreaBackfill(prisma, actor, parsed.data)
      : await setAreaBackfillStatus(prisma, actor, parsed.data.action, parsed.data.reason);
    return noStoreJson({ result });
  } catch (error) { return authErrorResponse(error); }
}

async function readJson(request: Request): Promise<unknown> { try { return await request.json(); } catch { return null; } }
