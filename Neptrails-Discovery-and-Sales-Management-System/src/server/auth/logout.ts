import type { PrismaClient } from "@prisma/client";

import { hashSessionToken } from "./session";

export async function logoutSession(
  client: PrismaClient,
  rawToken: string | null,
  now = new Date(),
): Promise<boolean> {
  if (!rawToken || rawToken.length > 1_024) {
    return false;
  }

  return client.$transaction(async (transaction) => {
    const session = await transaction.session.findUnique({
      where: {
        tokenHash: hashSessionToken(rawToken),
      },
      select: {
        id: true,
        userId: true,
        revokedAt: true,
      },
    });

    if (!session || session.revokedAt) {
      return false;
    }

    await transaction.session.update({
      where: { id: session.id },
      data: { revokedAt: now },
      select: { id: true },
    });

    await transaction.auditLog.create({
      data: {
        actorId: session.userId,
        action: "AUTH_LOGOUT",
        entityType: "Session",
        entityId: session.id,
        metadata: {
          source: "web-logout",
        },
      },
      select: { id: true },
    });

    return true;
  });
}
