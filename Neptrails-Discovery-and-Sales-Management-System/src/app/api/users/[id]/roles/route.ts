import { z } from "zod";

import { prisma } from "@/lib/db/prisma";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { AuthError } from "@/server/auth/errors";
import { requireSameOrigin } from "@/server/auth/origin";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import { setUserRoles } from "@/server/users/user-management";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

const requestSchema = z
  .object({
    roleIds: z.array(z.string().uuid()).max(100),
  })
  .strict();

export async function PUT(request: Request, context: RouteContext) {
  try {
    requireSameOrigin(request);
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const userId = parseUserId((await context.params).id);
    const parsed = requestSchema.safeParse(await readJson(request));
    if (!parsed.success) throw validationError("Select valid Roles.");

    const user = await setUserRoles(prisma, actor, userId, parsed.data.roleIds);
    return noStoreJson({ user });
  } catch (error) {
    return authErrorResponse(error);
  }
}

function parseUserId(value: string): string {
  const parsed = z.string().uuid().safeParse(value);
  if (!parsed.success) throw validationError("Invalid User identifier.");
  return parsed.data;
}

async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

function validationError(message: string): AuthError {
  return new AuthError("VALIDATION_ERROR", message, 400);
}
