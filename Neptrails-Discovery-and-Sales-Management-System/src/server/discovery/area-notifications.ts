import type { PrismaClient } from "@prisma/client";

import { assertPasswordChangeState, assertPermission } from "@/server/auth/current-user";
import { AuthError } from "@/server/auth/errors";
import type { AuthUser } from "@/server/auth/types";

export async function listAreaNotifications(client: PrismaClient, actor: AuthUser) {
  authorize(actor);
  const notifications = await client.userNotification.findMany({
    where: { recipientId: actor.id, discovery: { deletedAt: null } },
    orderBy: [{ readAt: "asc" }, { createdAt: "desc" }],
    take: 20,
    select: {
      id: true,
      type: true,
      readAt: true,
      createdAt: true,
      discovery: { select: { id: true, fid: true, name: true, propertyName: true } },
    },
  });
  return {
    notifications,
    unreadCount: notifications.filter(({ readAt }) => readAt === null).length,
  };
}

export async function markAreaNotificationRead(client: PrismaClient, actor: AuthUser, notificationId: string) {
  authorize(actor);
  const result = await client.userNotification.updateMany({
    where: { id: notificationId, recipientId: actor.id, discovery: { deletedAt: null }, readAt: null },
    data: { readAt: new Date() },
  });
  if (!result.count) {
    const existing = await client.userNotification.findFirst({ where: { id: notificationId, recipientId: actor.id, discovery: { deletedAt: null } }, select: { id: true, readAt: true } });
    if (!existing) throw new AuthError("NOT_FOUND", "Notification was not found.", 404);
    return existing;
  }
  return client.userNotification.findUnique({ where: { id: notificationId }, select: { id: true, readAt: true } });
}

function authorize(actor: AuthUser): void {
  assertPasswordChangeState(actor);
  assertPermission(actor, "DISCOVERY_VIEW");
}
