import type { PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/db/prisma";

import { assertPasswordChangeState } from "./current-user";
import { AuthError } from "./errors";
import { getSessionFromRequest } from "./session";
import type { AuthUser } from "./types";

export async function getAuthenticatedRequestUser(
  request: Request,
  client: PrismaClient = prisma,
): Promise<AuthUser> {
  const session = await getSessionFromRequest(request, client);

  if (!session) {
    throw new AuthError(
      "NOT_AUTHENTICATED",
      "Authentication is required.",
      401,
    );
  }

  assertPasswordChangeState(session.user);
  return session.user;
}
