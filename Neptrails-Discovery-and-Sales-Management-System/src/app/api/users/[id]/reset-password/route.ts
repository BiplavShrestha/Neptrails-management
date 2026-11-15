import { z } from "zod";

import { prisma } from "@/lib/db/prisma";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { AuthError } from "@/server/auth/errors";
import { requireSameOrigin } from "@/server/auth/origin";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import { resetUserPassword } from "@/server/users/user-management";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

const requestSchema = z
  .object({
    temporaryPassword: z.string().min(1).max(1_024),
  })
  .strict();

export async function POST(request: Request, context: RouteContext) {
  try {
    requireSameOrigin(request);
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const userId = parseUserId((await context.params).id);
    const parsed = requestSchema.safeParse(await readJson(request));
    if (!parsed.success) {
      throw new AuthError(
        "VALIDATION_ERROR",
        "Enter a valid temporary password.",
        400,
      );
    }

    const result = await resetUserPassword(
      prisma,
      actor,
      userId,
      parsed.data.temporaryPassword,
    );
    return noStoreJson(result);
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

async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}
