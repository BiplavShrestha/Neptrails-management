import { z } from "zod";

import { prisma } from "@/lib/db/prisma";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { setSessionCookie } from "@/server/auth/cookies";
import { AuthError } from "@/server/auth/errors";
import { loginWithPassword } from "@/server/auth/login";
import { requireSameOrigin } from "@/server/auth/origin";

export const runtime = "nodejs";

const loginRequestSchema = z
  .object({
    email: z.string().trim().min(1).max(320).email(),
    password: z.string().min(1).max(1_024),
  })
  .strict();

export async function POST(request: Request) {
  try {
    requireSameOrigin(request);

    const parsed = loginRequestSchema.safeParse(await readJson(request));
    if (!parsed.success) {
      throw new AuthError(
        "VALIDATION_ERROR",
        "Enter a valid email and password.",
        400,
      );
    }

    const result = await loginWithPassword(prisma, parsed.data, {
      userAgent: request.headers.get("user-agent") ?? undefined,
    });
    const response = noStoreJson({ user: result.user });
    setSessionCookie(response, result.session.rawToken, result.session.expiresAt);
    return response;
  } catch (error) {
    return authErrorResponse(error);
  }
}

async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}
