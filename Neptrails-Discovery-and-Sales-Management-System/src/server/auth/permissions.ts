import { Prisma, type PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/db/prisma";

import type { AuthUser } from "./types";

export const authUserSelect = Prisma.validator<Prisma.UserSelect>()({
  id: true,
  name: true,
  email: true,
  phone: true,
  isActive: true,
  mustChangePassword: true,
  userRoles: {
    where: {
      role: {
        isActive: true,
      },
    },
    select: {
      role: {
        select: {
          id: true,
          name: true,
          isActive: true,
          rolePermissions: {
            select: {
              permission: {
                select: {
                  key: true,
                },
              },
            },
          },
        },
      },
    },
  },
});

export type AuthUserRecord = Prisma.UserGetPayload<{
  select: typeof authUserSelect;
}>;

export function toAuthUser(user: AuthUserRecord): AuthUser {
  const activeAssignments = user.userRoles.filter(({ role }) => role.isActive);
  const roles = activeAssignments
    .map(({ role }) => ({ id: role.id, name: role.name }))
    .sort((left, right) => left.name.localeCompare(right.name));
  const permissions = [
    ...new Set(
      activeAssignments.flatMap(({ role }) =>
        role.rolePermissions.map(({ permission }) => permission.key),
      ),
    ),
  ].sort();

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    isActive: user.isActive,
    mustChangePassword: user.mustChangePassword,
    roles,
    permissions,
  };
}

export async function getEffectiveUser(
  userId: string,
  client: PrismaClient = prisma,
): Promise<AuthUser | null> {
  const user = await client.user.findUnique({
    where: { id: userId },
    select: authUserSelect,
  });

  if (!user?.isActive) {
    return null;
  }

  return toAuthUser(user);
}

export async function getEffectivePermissions(
  userId: string,
  client: PrismaClient = prisma,
): Promise<string[]> {
  return (await getEffectiveUser(userId, client))?.permissions ?? [];
}
