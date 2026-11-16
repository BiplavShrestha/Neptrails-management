import { z } from "zod";

import { prisma } from "@/lib/db/prisma";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { AuthError } from "@/server/auth/errors";
import { requireSameOrigin } from "@/server/auth/origin";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import { getUser, updateUserProfile } from "@/server/users/user-management";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

const userIdSchema = z.string().uuid();
const updateUserSchema = z
  .object({
    name: z.string().min(1).max(200).optional(),
    email: z.string().min(1).max(320).optional(),
    phone: z.string().max(100).nullable().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0);

export async function GET(request: Request, context: RouteContext) {
  try {
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const userId = await parseUserId(context);
    const user = await getUser(prisma, actor, userId);
    return noStoreJson({ user });
  } catch (error) {
    return authErrorResponse(error);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    requireSameOrigin(request);
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const userId = await parseUserId(context);
    const parsed = updateUserSchema.safeParse(await readJson(request));
    if (!parsed.success) {
      throw validationError("Enter valid profile changes.");
    }

    const user = await updateUserProfile(prisma, actor, userId, parsed.data);
    return noStoreJson({ user });
  } catch (error) {
    return authErrorResponse(error);
  }
}

async function parseUserId(context: RouteContext): Promise<string> {
  const parsed = userIdSchema.safeParse((await context.params).id);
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
