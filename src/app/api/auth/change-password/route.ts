import { z } from "zod";

import { prisma } from "@/lib/db/prisma";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { changePassword } from "@/server/auth/change-password";
import { clearSessionCookie } from "@/server/auth/cookies";
import { AuthError } from "@/server/auth/errors";
import { requireSameOrigin } from "@/server/auth/origin";
import { getSessionFromRequest } from "@/server/auth/session";

export const runtime = "nodejs";

const changePasswordRequestSchema = z
  .object({
    currentPassword: z.string().min(1).max(1_024),
    newPassword: z.string().min(1).max(1_024),
  })
  .strict();

export async function POST(request: Request) {
  try {
    requireSameOrigin(request);

    const session = await getSessionFromRequest(request, prisma);
    if (!session) {
      const response = authErrorResponse(
        new AuthError(
          "NOT_AUTHENTICATED",
          "Authentication is required.",
          401,
        ),
      );
      clearSessionCookie(response);
      return response;
    }

    const parsed = changePasswordRequestSchema.safeParse(await readJson(request));
    if (!parsed.success) {
      throw new AuthError(
        "VALIDATION_ERROR",
        "Current password and new password are required.",
        400,
      );
    }

    const result = await changePassword(prisma, session.id, parsed.data);
    return noStoreJson(result);
  } catch (error) {
    const response = authErrorResponse(error);
    if (error instanceof AuthError && error.code === "NOT_AUTHENTICATED") {
      clearSessionCookie(response);
    }
    return response;
  }
}

async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}
