import { cache } from "react";
import { redirect } from "next/navigation";

import {
  ANALYTICS_NAVIGATION_PERMISSIONS,
  MARKETING_NAVIGATION_PERMISSIONS,
  AREA_NAVIGATION_PERMISSIONS,
  AUDIT_NAVIGATION_PERMISSIONS,
  DATA_NAVIGATION_PERMISSIONS,
  DELETED_ITEMS_NAVIGATION_PERMISSIONS,
  DISCOVERY_NAVIGATION_PERMISSIONS,
  hasAnyPermission,
  SALES_NAVIGATION_PERMISSIONS,
  ROLES_NAVIGATION_PERMISSIONS,
  TYPE_NAVIGATION_PERMISSIONS,
  USERS_NAVIGATION_PERMISSIONS,
} from "@/components/app-shell/navigation";

import { getCurrentSession } from "./current-user";
import type { AuthUser } from "./types";

export type AppSection =
  | "dashboard"
  | "discoveries"
  | "discoveryTrailRoutes"
  | "discoveryAreas"
  | "discoveryTypes"
  | "sales"
  | "data"
  | "deletedItems"
  | "analytics"
  | "marketing"
  | "audit"
  | "users"
  | "roles"
  | "unauthorized";

export function getAppAccessRedirect(user: AuthUser | null): string | null {
  if (!user?.isActive) return "/login";
  if (user.mustChangePassword) return "/change-password";
  return null;
}

export function getRootDestination(user: AuthUser | null): string {
  return getAppAccessRedirect(user) ?? "/app";
}

export function canAccessAppSection(
  user: Pick<AuthUser, "permissions">,
  section: AppSection,
): boolean {
  switch (section) {
    case "dashboard":
    case "unauthorized":
      return true;
    case "discoveries":
      return hasAnyPermission(
        user.permissions,
        DISCOVERY_NAVIGATION_PERMISSIONS,
      );
    case "discoveryTypes":
      return hasAnyPermission(user.permissions, TYPE_NAVIGATION_PERMISSIONS);
    case "discoveryTrailRoutes":
    case "discoveryAreas":
      return hasAnyPermission(user.permissions, AREA_NAVIGATION_PERMISSIONS);
    case "sales":
      return hasAnyPermission(user.permissions, SALES_NAVIGATION_PERMISSIONS);
    case "data":
      return hasAnyPermission(user.permissions, DATA_NAVIGATION_PERMISSIONS);
    case "deletedItems":
      return hasAnyPermission(
        user.permissions,
        DELETED_ITEMS_NAVIGATION_PERMISSIONS,
      );
    case "analytics":
      return hasAnyPermission(
        user.permissions,
        ANALYTICS_NAVIGATION_PERMISSIONS,
      );
    case "marketing":
      return hasAnyPermission(user.permissions, MARKETING_NAVIGATION_PERMISSIONS);
    case "audit":
      return hasAnyPermission(user.permissions, AUDIT_NAVIGATION_PERMISSIONS);
    case "users":
      return hasAnyPermission(user.permissions, USERS_NAVIGATION_PERMISSIONS);
    case "roles":
      return hasAnyPermission(user.permissions, ROLES_NAVIGATION_PERMISSIONS);
    default:
      return false;
  }
}

const resolveAppUser = cache(async (): Promise<AuthUser> => {
  const session = await getCurrentSession();
  const destination = getAppAccessRedirect(session?.user ?? null);

  if (destination) {
    redirect(destination);
  }

  return session!.user;
});

export async function requireAppUser(): Promise<AuthUser> {
  return resolveAppUser();
}

export async function requireAppSection(
  section: AppSection,
): Promise<AuthUser> {
  const user = await resolveAppUser();

  if (!canAccessAppSection(user, section)) {
    redirect("/app/unauthorized");
  }

  return user;
}
