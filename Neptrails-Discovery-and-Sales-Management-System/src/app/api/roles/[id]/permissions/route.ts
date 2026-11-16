import { z } from "zod";

import { prisma } from "@/lib/db/prisma";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { AuthError } from "@/server/auth/errors";
import { requireSameOrigin } from "@/server/auth/origin";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import { replaceRolePermissions } from "@/server/roles/role-management";

export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };
const schema = z.object({ permissionIds: z.array(z.string().uuid()).max(100) }).strict();

export async function PUT(request: Request, context: Context) {
  try {
    requireSameOrigin(request);
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const id = z.string().uuid().safeParse((await context.params).id);
    if (!id.success) throw new AuthError("VALIDATION_ERROR", "Invalid Role identifier.", 400);
    const length = Number(request.headers.get("content-length") ?? 0);
    if (length > 16_384 || !request.body) throw new AuthError("VALIDATION_ERROR", "Role request is invalid or too large.", 400);
    const reader = request.body.getReader(); const decoder = new TextDecoder(); let size = 0; let body = "";
    while (true) { const part = await reader.read(); if (part.done) break; size += part.value.byteLength; if (size > 16_384) { await reader.cancel().catch(() => undefined); throw new AuthError("VALIDATION_ERROR", "Role request is too large.", 400); } body += decoder.decode(part.value, { stream: true }); }
    body += decoder.decode();
    let value: unknown; try { value = JSON.parse(body); } catch { throw new AuthError("VALIDATION_ERROR", "Role request must be valid JSON.", 400); }
    const parsed = schema.safeParse(value);
    if (!parsed.success) throw new AuthError("VALIDATION_ERROR", "Select valid catalog Permissions.", 400);
    return noStoreJson(await replaceRolePermissions(prisma, actor, id.data, parsed.data.permissionIds));
  } catch (error) { return authErrorResponse(error); }
}
