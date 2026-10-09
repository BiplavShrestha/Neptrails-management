import { prisma } from "@/lib/db/prisma";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { clearSessionCookie } from "@/server/auth/cookies";
import { SESSION_COOKIE_NAME } from "@/server/auth/config";
import { logoutSession } from "@/server/auth/logout";
import { requireSameOrigin } from "@/server/auth/origin";
import { getCookieValue } from "@/server/auth/session";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    requireSameOrigin(request);

    const rawToken = getCookieValue(
      request.headers.get("cookie"),
      SESSION_COOKIE_NAME,
    );
    await logoutSession(prisma, rawToken);

    const response = noStoreJson({ ok: true });
    clearSessionCookie(response);
    return response;
  } catch (error) {
    return authErrorResponse(error);
  }
}
