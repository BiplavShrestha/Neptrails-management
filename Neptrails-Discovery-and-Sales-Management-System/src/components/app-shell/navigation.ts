import { canReviewWorkflowMigration } from "@/lib/discovery-workflow";
import type { AuthUser } from "@/server/auth/types";

export const DISCOVERY_NAVIGATION_PERMISSIONS = [
  "DISCOVERY_VIEW",
  "DISCOVERY_CREATE",
  "DISCOVERY_EDIT",
  "DISCOVERY_STATUS_CHANGE",
] as const;

export const TYPE_NAVIGATION_PERMISSIONS = ["TYPE_VIEW"] as const;
export const AREA_NAVIGATION_PERMISSIONS = ["AREA_VIEW"] as const;

export const SALES_NAVIGATION_PERMISSIONS = [
  "CONTACT_VIEW",
  "CONTACT_CREATE",
  "TASK_VIEW",
  "CLAIM_VIEW",
] as const;

export const DATA_NAVIGATION_PERMISSIONS = [
  "CUSTOM_TABLE_VIEW",
  "CUSTOM_RECORD_VIEW",
  "IMPORT_DATA",
  "EXPORT_DATA",
] as const;

export const ANALYTICS_NAVIGATION_PERMISSIONS = ["ANALYTICS_VIEW"] as const;
export const MARKETING_NAVIGATION_PERMISSIONS = ["ANALYTICS_VIEW"] as const;
export const USERS_NAVIGATION_PERMISSIONS = ["USER_VIEW"] as const;
export const ROLES_NAVIGATION_PERMISSIONS = ["ROLE_MANAGE"] as const;
export const AUDIT_NAVIGATION_PERMISSIONS = ["AUDIT_VIEW"] as const;
export const DELETED_ITEMS_NAVIGATION_PERMISSIONS = [
  "DELETED_ITEMS_VIEW",
] as const;

export type NavigationIcon =
  | "analytics"
  | "marketing"
  | "trail-route"
  | "area"
  | "audit"
  | "dashboard"
  | "data"
  | "deleted"
  | "discovery"
  | "roles"
  | "sales"
  | "type"
  | "users";

export type NavigationItemId =
  | "migration-review"
  | "analytics"
  | "marketing"
  | "audit"
  | "dashboard"
  | "data"
  | "deleted-items"
  | "roles"
  | "discovery"
  | "discovery-trail-routes"
  | "discovery-areas"
  | "discovery-types"
  | "discoveries"
  | "sales"
  | "users";

export type NavigationItem = {
  id: NavigationItemId;
  label: string;
  href?: string;
  icon: NavigationIcon;
  children?: NavigationItem[];
};

export type NavigationGroup = {
  id: "workspace" | "admin";
  label: string;
  items: NavigationItem[];
};

export type AppShellUser = {
  name: string;
  email: string;
  roles: readonly { name: string }[];
  permissions: readonly string[];
};

type NavigationDefinition = Omit<NavigationItem, "children"> & {
  children?: readonly NavigationDefinition[];
  requiredAnyPermission?: readonly string[];
};

type NavigationGroupDefinition = Omit<NavigationGroup, "items"> & {
  items: readonly NavigationDefinition[];
};

const NAVIGATION_DEFINITIONS: readonly NavigationGroupDefinition[] = [
  {
    id: "workspace",
    label: "Workspace",
    items: [
      {
        id: "dashboard",
        label: "Dashboard",
        href: "/app",
        icon: "dashboard",
      },
      {
        id: "discovery",
        label: "Discovery",
        icon: "discovery",
        children: [
          {
            id: "discoveries",
            label: "Discoveries",
            href: "/app/discoveries",
            icon: "discovery",
            requiredAnyPermission: DISCOVERY_NAVIGATION_PERMISSIONS,
          },
          {
            id: "discovery-types",
            label: "Types",
            href: "/app/discoveries/types",
            icon: "type",
            requiredAnyPermission: TYPE_NAVIGATION_PERMISSIONS,
          },
          {
            id: "discovery-areas",
            label: "Areas",
            href: "/app/discoveries/areas",
            icon: "area",
            requiredAnyPermission: AREA_NAVIGATION_PERMISSIONS,
          },
          {
            id: "discovery-trail-routes", label: "Trail Routes",
            href: "/app/discoveries/trail-routes", icon: "trail-route",
            requiredAnyPermission: AREA_NAVIGATION_PERMISSIONS,
          },
        ],
      },
      {
        id: "sales",
        label: "Sales",
        href: "/app/sales",
        icon: "sales",
        requiredAnyPermission: SALES_NAVIGATION_PERMISSIONS,
      },
      {
        id: "marketing",
        label: "Marketing",
        href: "/app/marketing",
        icon: "marketing",
        requiredAnyPermission: MARKETING_NAVIGATION_PERMISSIONS,
      },
      {
        id: "data",
        label: "Data Management",
        href: "/app/data",
        icon: "data",
        requiredAnyPermission: DATA_NAVIGATION_PERMISSIONS,
      },
      {
        id: "analytics",
        label: "Analytics",
        href: "/app/analytics",
        icon: "analytics",
        requiredAnyPermission: ANALYTICS_NAVIGATION_PERMISSIONS,
      },
    ],
  },
  {
    id: "admin",
    label: "Admin",
    items: [
      {
        id: "users",
        label: "Users",
        href: "/app/users",
        icon: "users",
        requiredAnyPermission: USERS_NAVIGATION_PERMISSIONS,
      },
      {
        id: "roles",
        label: "Roles",
        href: "/app/admin/roles",
        icon: "roles",
        requiredAnyPermission: ROLES_NAVIGATION_PERMISSIONS,
      },
      {
        id: "audit",
        label: "Audit",
        href: "/app/admin/audit",
        icon: "audit",
        requiredAnyPermission: AUDIT_NAVIGATION_PERMISSIONS,
      },
      {
        id: "deleted-items",
        label: "Deleted Items",
        href: "/app/admin/deleted-items",
        icon: "deleted",
        requiredAnyPermission: DELETED_ITEMS_NAVIGATION_PERMISSIONS,
      },
    ],
  },
];

export function hasAnyPermission(
  permissions: Iterable<string>,
  requiredPermissions: readonly string[],
): boolean {
  const permissionSet =
    permissions instanceof Set ? permissions : new Set(permissions);

  return requiredPermissions.some((permission) => permissionSet.has(permission));
}

export function buildNavigation(
  permissions: readonly string[],
  roles: readonly { name: string }[] = [],
): NavigationGroup[] {
  const permissionSet = new Set(permissions);

  return NAVIGATION_DEFINITIONS.map((group) => ({
    id: group.id,
    label: group.label,
    items: [
      ...(group.id === "admin" && canReviewWorkflowMigration({ roles }) ? [{ id: "migration-review" as const, label: "Migration Review", href: "/app/admin/migration-review", icon: "audit" as const }] : []),
      ...group.items.flatMap((item) => {
      const visibleItem = buildNavigationItem(item, permissionSet);
      return visibleItem ? [visibleItem] : [];
    })],
  })).filter((group) => group.items.length > 0);
}

function buildNavigationItem(
  definition: NavigationDefinition,
  permissions: ReadonlySet<string>,
): NavigationItem | null {
  const children = definition.children?.flatMap((child) => {
    const visibleChild = buildNavigationItem(child, permissions);
    return visibleChild ? [visibleChild] : [];
  });
  const hasRequiredPermission =
    !definition.requiredAnyPermission ||
    hasAnyPermission(permissions, definition.requiredAnyPermission);

  if (!hasRequiredPermission || (definition.children && children?.length === 0)) {
    return null;
  }

  return {
    id: definition.id,
    label: definition.label,
    icon: definition.icon,
    ...(definition.href ? { href: definition.href } : {}),
    ...(children?.length ? { children } : {}),
  };
}

export function toAppShellUser(
  user: AuthUser,
): AppShellUser {
  return {
    name: user.name,
    email: user.email,
    roles: user.roles.map(({ name }) => ({ name })),
    permissions: user.permissions,
  };
}

export function isNavigationItemActive(
  pathname: string,
  href: string,
): boolean {
  const normalizedPathname = normalizePathname(pathname);
  const normalizedHref = normalizePathname(href);

  if (normalizedHref === "/app") {
    return normalizedPathname === normalizedHref;
  }

  return (
    normalizedPathname === normalizedHref ||
    normalizedPathname.startsWith(`${normalizedHref}/`)
  );
}

export function findActiveNavigationItem(
  groups: readonly NavigationGroup[],
  pathname: string,
): NavigationItem | null {
  let activeItem: NavigationItem | null = null;

  for (const group of groups) {
    for (const item of group.items) {
      const candidate = findActiveItem(item, pathname);
      if (
        candidate?.href &&
        (!activeItem?.href || candidate.href.length > activeItem.href.length)
      ) {
        activeItem = candidate;
      }
    }
  }

  return activeItem;
}

function findActiveItem(
  item: NavigationItem,
  pathname: string,
): NavigationItem | null {
  let activeItem: NavigationItem | null = null;

  for (const child of item.children ?? []) {
    const activeChild = findActiveItem(child, pathname);
    if (
      activeChild?.href &&
      (!activeItem?.href || activeChild.href.length > activeItem.href.length)
    ) {
      activeItem = activeChild;
    }
  }

  if (
    item.href &&
    isNavigationItemActive(pathname, item.href) &&
    (!activeItem?.href || item.href.length > activeItem.href.length)
  ) {
    activeItem = item;
  }

  return activeItem;
}

function normalizePathname(pathname: string): string {
  if (pathname.length > 1 && pathname.endsWith("/")) {
    return pathname.replace(/\/+$/, "");
  }

  return pathname;
}
