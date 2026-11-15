import { z } from "zod";

import { prisma } from "@/lib/db/prisma";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { requireSameOrigin } from "@/server/auth/origin";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import { AuthError } from "@/server/auth/errors";
import { createAndAssignManualArea, findManualAreaDuplicates } from "@/server/discovery/area-assignment-management";
import { parseDiscoveryId } from "../../../request";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };
const locationSchema = z.object({ latitude: z.number().finite().min(-90).max(90), longitude: z.number().finite().min(-180).max(180) }).strict();
const schema = z.object({
  name: z.string().min(1).max(200),
  geographicContext: z.string().min(1).max(300),
  nameNe: z.string().max(200).nullable().optional(),
  areaType: z.string().max(100).nullable().optional(),
  description: z.string().max(10_000).nullable().optional(),
  location: locationSchema.nullable().optional(),
  overridePossibleMatchesReason: z.string().max(2_000).nullable().optional(),
}).strict();

export async function POST(request: Request, context: RouteContext) {
  try {
    requireSameOrigin(request);
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const discoveryId = parseDiscoveryId((await context.params).id);
    const parsed = schema.safeParse(await readJson(request));
    if (!parsed.success) throw new AuthError("VALIDATION_ERROR", "Enter valid Area details and geographic context.", 400);
    if (!parsed.data.overridePossibleMatchesReason?.trim()) {
      const duplicateCandidates = await findManualAreaDuplicates(prisma, actor, parsed.data);
      if (duplicateCandidates.length) return noStoreJson({ created: false, duplicateCandidates });
    }
    const result = await createAndAssignManualArea(prisma, actor, discoveryId, parsed.data);
    return noStoreJson(result, result.created ? 201 : 200);
  } catch (error) {
    return authErrorResponse(error);
  }
}

async function readJson(request: Request): Promise<unknown> {
  try { return await request.json(); } catch { return null; }
}
