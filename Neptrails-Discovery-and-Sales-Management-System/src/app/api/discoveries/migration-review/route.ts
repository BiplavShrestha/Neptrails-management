import { DiscoveryStatus, WorkflowMigrationState } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import { listWorkflowMigrations } from "@/server/discoveries/workflow-migration";
import { validationError } from "../request";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const querySchema = z.object({
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  search: z.string().max(500).optional(),
  state: z.enum(WorkflowMigrationState).default("PENDING"),
  originalStatus: z.enum(DiscoveryStatus).optional(),
}).strict();
export async function GET(request: Request) {
  try {
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const query = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!query.success) throw validationError("Enter valid migration review filters.");
    return noStoreJson(await listWorkflowMigrations(prisma, actor, query.data));
  } catch (error) { return authErrorResponse(error); }
}
