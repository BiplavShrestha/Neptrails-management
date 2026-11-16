import { z } from "zod";

import { prisma } from "@/lib/db/prisma";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { AuthError } from "@/server/auth/errors";
import { requireSameOrigin } from "@/server/auth/origin";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import { createRole, listRoles } from "@/server/roles/role-management";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const querySchema = z.object({ page: z.coerce.number().int().min(1).max(100_000).default(1), search: z.string().max(100).optional(), status: z.enum(["all", "active", "inactive"]).default("all") }).strict();
const createSchema = z.object({ name: z.string().min(1).max(100), description: z.string().max(2_000).nullable().optional() }).strict();

export async function GET(request: Request) {
  try {
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const query = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams.entries()));
    if (!query.success) throw new AuthError("VALIDATION_ERROR", "Invalid Role list query.", 400);
    return noStoreJson(await listRoles(prisma, actor, query.data));
  } catch (error) { return authErrorResponse(error); }
}

export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const parsed = createSchema.safeParse(await readJson(request));
    if (!parsed.success) throw new AuthError("VALIDATION_ERROR", "Enter valid Role details.", 400);
    return noStoreJson({ role: await createRole(prisma, actor, parsed.data) }, 201);
  } catch (error) { return authErrorResponse(error); }
}

async function readJson(request: Request) {
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > 16_384 || !request.body) throw new AuthError("VALIDATION_ERROR", "Role request is invalid or too large.", 400);
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let body = "";
  while (true) {
    const part = await reader.read();
    if (part.done) break;
    size += part.value.byteLength;
    if (size > 16_384) { await reader.cancel().catch(() => undefined); throw new AuthError("VALIDATION_ERROR", "Role request is too large.", 400); }
    body += decoder.decode(part.value, { stream: true });
  }
  body += decoder.decode();
  try { return JSON.parse(body); } catch { throw new AuthError("VALIDATION_ERROR", "Role request must be valid JSON.", 400); }
}
