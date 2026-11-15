import assert from "node:assert/strict";
import test from "node:test";

import {
  ANALYTICS_NAVIGATION_PERMISSIONS,
  MARKETING_NAVIGATION_PERMISSIONS,
  AREA_NAVIGATION_PERMISSIONS,
  AUDIT_NAVIGATION_PERMISSIONS,
  buildNavigation,
  DATA_NAVIGATION_PERMISSIONS,
  DELETED_ITEMS_NAVIGATION_PERMISSIONS,
  DISCOVERY_NAVIGATION_PERMISSIONS,
  SALES_NAVIGATION_PERMISSIONS,
  ROLES_NAVIGATION_PERMISSIONS,
  TYPE_NAVIGATION_PERMISSIONS,
  USERS_NAVIGATION_PERMISSIONS,
  type NavigationItemId,
} from "@/components/app-shell/navigation";

import {
  canAccessAppSection,
  getAppAccessRedirect,
  getRootDestination,
  type AppSection,
} from "./page-access";
import type { AuthUser } from "./types";

function makeUser(
  permissions: string[] = [],
  overrides: Partial<AuthUser> = {},
): AuthUser {
  return {
    id: "isolated-user-id",
    name: "Isolated User",
    email: "isolated@example.com",
    phone: null,
    isActive: true,
    mustChangePassword: false,
    roles: [],
    permissions,
    ...overrides,
  };
}

test("Role administration requires ROLE_MANAGE without a role-name shortcut", () => {
  assert.equal(canAccessAppSection(makeUser([...ROLES_NAVIGATION_PERMISSIONS]), "roles"), true);
  assert.equal(canAccessAppSection(makeUser(["USER_EDIT"]), "roles"), false);
  assert.equal(canAccessAppSection(makeUser([], { roles: [{ id: "1", name: "SUPER_ADMIN" }] }), "roles"), false);
});

function visibleItemIds(permissions: readonly string[]): NavigationItemId[] {
  return buildNavigation(permissions).flatMap(({ items }) =>
    items.flatMap(function collect(item): NavigationItemId[] {
      return item.children?.length
        ? item.children.flatMap(collect)
        : [item.id];
    }),
  );
}

test("application access redirects unauthenticated, inactive, and forced-change Users", () => {
  assert.equal(getAppAccessRedirect(null), "/login");
  assert.equal(
    getAppAccessRedirect(makeUser([], { isActive: false })),
    "/login",
  );
  assert.equal(
    getAppAccessRedirect(makeUser([], { mustChangePassword: true })),
    "/change-password",
  );
  assert.equal(getAppAccessRedirect(makeUser()), null);
});

test("root destination remains server-resolved from authentication state", () => {
  assert.equal(getRootDestination(null), "/login");
  assert.equal(
    getRootDestination(makeUser([], { mustChangePassword: true })),
    "/change-password",
  );
  assert.equal(getRootDestination(makeUser()), "/app");
});

test("Dashboard and the safe unauthorized state allow every normal authenticated User", () => {
  const user = makeUser();

  assert.equal(canAccessAppSection(user, "dashboard"), true);
  assert.equal(canAccessAppSection(user, "unauthorized"), true);
});

test("navigation visibility and protected-route access share one permission policy", async (t) => {
  const cases: Array<{
    item: NavigationItemId;
    permissions: readonly string[];
    section: AppSection;
  }> = [
    {
      item: "discoveries",
      permissions: DISCOVERY_NAVIGATION_PERMISSIONS,
      section: "discoveries",
    },
    {
      item: "discovery-types",
      permissions: TYPE_NAVIGATION_PERMISSIONS,
      section: "discoveryTypes",
    },
    { item: "discovery-trail-routes", permissions: AREA_NAVIGATION_PERMISSIONS, section: "discoveryTrailRoutes" },
    {
      item: "discovery-areas",
      permissions: AREA_NAVIGATION_PERMISSIONS,
      section: "discoveryAreas",
    },
    {
      item: "sales",
      permissions: SALES_NAVIGATION_PERMISSIONS,
      section: "sales",
    },
    {
      item: "data",
      permissions: DATA_NAVIGATION_PERMISSIONS,
      section: "data",
    },
    {
      item: "marketing",
      permissions: MARKETING_NAVIGATION_PERMISSIONS,
      section: "marketing",
    },
    {
      item: "analytics",
      permissions: ANALYTICS_NAVIGATION_PERMISSIONS,
      section: "analytics",
    },
    {
      item: "users",
      permissions: USERS_NAVIGATION_PERMISSIONS,
      section: "users",
    },
    {
      item: "audit",
      permissions: AUDIT_NAVIGATION_PERMISSIONS,
      section: "audit",
    },
    {
      item: "deleted-items",
      permissions: DELETED_ITEMS_NAVIGATION_PERMISSIONS,
      section: "deletedItems",
    },
  ];

  for (const testCase of cases) {
    await t.test(testCase.section, () => {
      for (const permission of testCase.permissions) {
        const user = makeUser([permission]);

        assert.equal(canAccessAppSection(user, testCase.section), true);
        assert.equal(
          visibleItemIds(user.permissions).includes(testCase.item),
          true,
        );
      }

      const userWithoutPermission = makeUser(["UNRELATED_PERMISSION"]);
      assert.equal(
        canAccessAppSection(userWithoutPermission, testCase.section),
        false,
      );
      assert.equal(
        visibleItemIds(userWithoutPermission.permissions).includes(
          testCase.item,
        ),
        false,
      );
    });
  }
});

test("unknown application sections remain default-deny", () => {
  assert.equal(
    canAccessAppSection(
      makeUser([
        "DISCOVERY_VIEW",
        "CONTACT_VIEW",
        "CUSTOM_TABLE_VIEW",
        "ANALYTICS_VIEW",
        "USER_VIEW",
      ]),
      "unknown" as AppSection,
    ),
    false,
  );
});
