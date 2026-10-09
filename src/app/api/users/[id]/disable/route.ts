import { z } from "zod";

import { prisma } from "@/lib/db/prisma";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { AuthError } from "@/server/auth/errors";
import { requireSameOrigin } from "@/server/auth/origin";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import { disableUser } from "@/server/users/user-management";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: RouteContext) {
  try {
    requireSameOrigin(request);
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const userId = parseUserId((await context.params).id);
    const user = await disableUser(prisma, actor, userId);
    return noStoreJson({ user });
  } catch (error) {
    return authErrorResponse(error);
  }
}

function parseUserId(value: string): string {
  const parsed = z.string().uuid().safeParse(value);
  if (!parsed.success) {
    throw new AuthError("VALIDATION_ERROR", "Invalid User identifier.", 400);
  }
  return parsed.data;
}
