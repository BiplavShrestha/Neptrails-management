import { prisma } from "@/lib/db/prisma";
import { noStoreJson } from "@/server/auth/api-response";
import { clearSessionCookie } from "@/server/auth/cookies";
import { getSessionFromRequest } from "@/server/auth/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const session = await getSessionFromRequest(request, prisma);

    if (!session) {
      const response = noStoreJson(
        {
          error: {
            code: "NOT_AUTHENTICATED",
            message: "Authentication is required.",
          },
        },
        401,
      );
      clearSessionCookie(response);
      return response;
    }

    return noStoreJson({ user: session.user });
  } catch {
    return noStoreJson(
      {
        error: {
          code: "AUTHENTICATION_UNAVAILABLE",
          message: "Authentication is temporarily unavailable.",
        },
      },
      503,
    );
  }
}
