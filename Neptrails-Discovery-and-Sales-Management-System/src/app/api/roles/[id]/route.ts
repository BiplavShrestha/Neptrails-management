import { z } from "zod";

import { prisma } from "@/lib/db/prisma";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { AuthError } from "@/server/auth/errors";
import { requireSameOrigin } from "@/server/auth/origin";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import { getRole, updateRole } from "@/server/roles/role-management";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };
const editSchema = z.object({ name: z.string().min(1).max(100).optional(), description: z.string().max(2_000).nullable().optional(), isActive: z.boolean().optional() }).strict();

export async function GET(request: Request, context: Context) {
  try {
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const roleId = parseId((await context.params).id);
    return noStoreJson({ role: await getRole(prisma, actor, roleId) });
  } catch (error) { return authErrorResponse(error); }
}

export async function PATCH(request: Request, context: Context) {
  try {
    requireSameOrigin(request);
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const roleId = parseId((await context.params).id);
    const parsed = editSchema.safeParse(await readJson(request));
    if (!parsed.success) throw new AuthError("VALIDATION_ERROR", "Enter valid Role details.", 400);
    return noStoreJson({ role: await updateRole(prisma, actor, roleId, parsed.data) });
  } catch (error) { return authErrorResponse(error); }
}

function parseId(value: string) { const parsed = z.string().uuid().safeParse(value); if (!parsed.success) throw new AuthError("VALIDATION_ERROR", "Invalid Role identifier.", 400); return parsed.data; }
async function readJson(request: Request) {
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > 16_384 || !request.body) throw new AuthError("VALIDATION_ERROR", "Role request is invalid or too large.", 400);
  const reader = request.body.getReader(); const decoder = new TextDecoder(); let size = 0; let body = "";
  while (true) { const part = await reader.read(); if (part.done) break; size += part.value.byteLength; if (size > 16_384) { await reader.cancel().catch(() => undefined); throw new AuthError("VALIDATION_ERROR", "Role request is too large.", 400); } body += decoder.decode(part.value, { stream: true }); }
  body += decoder.decode(); try { return JSON.parse(body); } catch { throw new AuthError("VALIDATION_ERROR", "Role request must be valid JSON.", 400); }
}
