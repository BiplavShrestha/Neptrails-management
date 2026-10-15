import assert from "node:assert/strict";
import test from "node:test";

import {
  toAuthUser,
  type AuthUserRecord,
} from "@/server/auth/permissions";

import {
  ANALYTICS_NAVIGATION_PERMISSIONS,
  AREA_NAVIGATION_PERMISSIONS,
  AUDIT_NAVIGATION_PERMISSIONS,
  buildNavigation,
  DATA_NAVIGATION_PERMISSIONS,
  DELETED_ITEMS_NAVIGATION_PERMISSIONS,
  DISCOVERY_NAVIGATION_PERMISSIONS,
  findActiveNavigationItem,
  isNavigationItemActive,
  SALES_NAVIGATION_PERMISSIONS,
  ROLES_NAVIGATION_PERMISSIONS,
  TYPE_NAVIGATION_PERMISSIONS,
  toAppShellUser,
  USERS_NAVIGATION_PERMISSIONS,
  type NavigationItemId,
  type NavigationItem,
} from "./navigation";

function visibleItemIds(permissions: readonly string[]): NavigationItemId[] {
  return buildNavigation(permissions).flatMap((group) => leafIds(group.items));
}

test("Role navigation requires ROLE_MANAGE and is independent from User Management", () => {
  assert.ok(visibleItemIds([...ROLES_NAVIGATION_PERMISSIONS]).includes("roles"));
  assert.ok(!visibleItemIds([...USERS_NAVIGATION_PERMISSIONS]).includes("roles"));
});

function leafIds(items: readonly NavigationItem[]): NavigationItemId[] {
  return items.flatMap((item) =>
    item.children?.length ? leafIds(item.children) : [item.id],
  );
}

test("Dashboard is visible with an otherwise empty permission set", () => {
  assert.deepEqual(visibleItemIds([]), ["dashboard"]);
  assert.deepEqual(visibleItemIds(["UNRELATED_PERMISSION"]), ["dashboard"]);
});

test("each Discovery access permission exposes Discovery navigation", async (t) => {
  for (const permission of DISCOVERY_NAVIGATION_PERMISSIONS) {
    await t.test(permission, () => {
      assert.ok(visibleItemIds([permission]).includes("discoveries"));
    });
  }
});

test("Type and Area navigation use their exact view permissions", () => {
  assert.deepEqual(visibleItemIds([...TYPE_NAVIGATION_PERMISSIONS]), [
    "dashboard",
    "discovery-types",
  ]);
  assert.deepEqual(visibleItemIds([...AREA_NAVIGATION_PERMISSIONS]), [
    "dashboard",
    "discovery-areas",
    "discovery-trail-routes",
  ]);
  assert.equal(
    visibleItemIds([...TYPE_NAVIGATION_PERMISSIONS]).includes("discovery-areas"),
    false,
  );
  assert.equal(
    visibleItemIds([...AREA_NAVIGATION_PERMISSIONS]).includes("discovery-types"),
    false,
  );
});

test("each Sales access permission exposes Sales navigation", async (t) => {
  for (const permission of SALES_NAVIGATION_PERMISSIONS) {
    await t.test(permission, () => {
      assert.ok(visibleItemIds([permission]).includes("sales"));
    });
  }
});

test("each Data Management access permission exposes Data navigation", async (t) => {
  for (const permission of DATA_NAVIGATION_PERMISSIONS) {
    await t.test(permission, () => {
      assert.ok(visibleItemIds([permission]).includes("data"));
    });
  }
});

test("Analytics, Users, Audit, and Deleted Items require their explicit view permissions", () => {
  assert.ok(
    visibleItemIds([...ANALYTICS_NAVIGATION_PERMISSIONS]).includes(
      "analytics",
    ),
  );
  assert.ok(
    !visibleItemIds([...USERS_NAVIGATION_PERMISSIONS]).includes("analytics"),
  );
  assert.ok(
    visibleItemIds([...USERS_NAVIGATION_PERMISSIONS]).includes("users"),
  );
  assert.ok(
    !visibleItemIds([...ANALYTICS_NAVIGATION_PERMISSIONS]).includes("users"),
  );
  assert.ok(
    visibleItemIds([...AUDIT_NAVIGATION_PERMISSIONS]).includes("audit"),
  );
  assert.ok(
    !visibleItemIds([...USERS_NAVIGATION_PERMISSIONS]).includes("audit"),
  );
  assert.ok(
    !visibleItemIds([...AUDIT_NAVIGATION_PERMISSIONS]).includes("users"),
  );
  assert.ok(
    visibleItemIds([...DELETED_ITEMS_NAVIGATION_PERMISSIONS]).includes(
      "deleted-items",
    ),
  );
  assert.ok(
    !visibleItemIds([...AUDIT_NAVIGATION_PERMISSIONS]).includes("deleted-items"),
  );
});

test("Admin group is omitted when no accessible Admin entry remains", () => {
  assert.equal(
    buildNavigation([]).some(({ id }) => id === "admin"),
    false,
  );
  assert.equal(
    buildNavigation([...USERS_NAVIGATION_PERMISSIONS]).some(
      ({ id }) => id === "admin",
    ),
    true,
  );
  assert.equal(
    buildNavigation([...AUDIT_NAVIGATION_PERMISSIONS]).some(
      ({ id }) => id === "admin",
    ),
    true,
  );
  assert.equal(
    buildNavigation([...DELETED_ITEMS_NAVIGATION_PERMISSIONS]).some(
      ({ id }) => id === "admin",
    ),
    true,
  );
});

test("multiple permissions combine navigation without role-name shortcuts", () => {
  assert.deepEqual(
    visibleItemIds([
      "DISCOVERY_VIEW",
      "CONTACT_VIEW",
      "CUSTOM_RECORD_VIEW",
      "ANALYTICS_VIEW",
      "USER_VIEW",
      "AUDIT_VIEW",
      "DELETED_ITEMS_VIEW",
    ]),
    ["dashboard", "discoveries", "sales", "marketing", "data", "analytics", "users", "audit", "deleted-items"],
  );
});

test("only permissions from active Roles drive navigation", () => {
  const effectiveUser = toAuthUser({
    id: "internal-user-id",
    name: "Navigation Tester",
    email: "navigation@example.com",
    phone: null,
    isActive: true,
    mustChangePassword: false,
    userRoles: [
      {
        role: {
          id: "active-discovery-role",
          name: "ACTIVE_DISCOVERY",
          isActive: true,
          rolePermissions: [
            { permission: { key: "DISCOVERY_VIEW" } },
            { permission: { key: "ANALYTICS_VIEW" } },
          ],
        },
      },
      {
        role: {
          id: "inactive-admin-role",
          name: "INACTIVE_ADMIN",
          isActive: false,
          rolePermissions: [
            { permission: { key: "USER_VIEW" } },
            { permission: { key: "CONTACT_VIEW" } },
          ],
        },
      },
    ],
  } satisfies AuthUserRecord);

  assert.deepEqual(visibleItemIds(effectiveUser.permissions), [
    "dashboard",
    "discoveries",
    "marketing",
    "analytics",
  ]);
  assert.deepEqual(effectiveUser.roles, [
    { id: "active-discovery-role", name: "ACTIVE_DISCOVERY" },
  ]);
});

test("the client shell User model excludes identifiers and secret-like extras", () => {
  const sourceUser = {
    id: "internal-user-id",
    name: "Safe User",
    email: "safe@example.com",
    phone: "+977000000000",
    isActive: true,
    mustChangePassword: false,
    roles: [{ id: "internal-role-id", name: "VIEWER" }],
    permissions: ["DISCOVERY_VIEW"],
    passwordHash: "must-not-render",
    tokenHash: "must-not-render",
    sessionId: "must-not-render",
  };
  const shellUser = toAppShellUser(sourceUser);

  assert.deepEqual(Object.keys(shellUser).sort(), [
    "email",
    "name",
    "roles",
  ]);
  assert.deepEqual(shellUser.roles, [{ name: "VIEWER" }]);

  const serialized = JSON.stringify(shellUser);
  for (const forbidden of [
    "internal-user-id",
    "internal-role-id",
    "+977000000000",
    "passwordHash",
    "tokenHash",
    "sessionId",
    "DISCOVERY_VIEW",
    "must-not-render",
  ]) {
    assert.equal(serialized.includes(forbidden), false);
  }
});

test("active route matching accepts exact and nested paths only", () => {
  assert.equal(isNavigationItemActive("/app/users", "/app/users"), true);
  assert.equal(
    isNavigationItemActive("/app/users/example", "/app/users"),
    true,
  );
  assert.equal(isNavigationItemActive("/app/users/", "/app/users"), true);
  assert.equal(isNavigationItemActive("/app/users-old", "/app/users"), false);
  assert.equal(isNavigationItemActive("/app", "/app"), true);
  assert.equal(isNavigationItemActive("/app/analytics", "/app"), false);
});

test("active item resolution identifies the permitted parent section", () => {
  const navigation = buildNavigation([
    "DISCOVERY_VIEW",
    "TYPE_VIEW",
    "AREA_VIEW",
    "USER_VIEW",
    "AUDIT_VIEW",
    "DELETED_ITEMS_VIEW",
  ]);

  assert.equal(
    findActiveNavigationItem(navigation, "/app/discoveries/example")?.id,
    "discoveries",
  );
  assert.equal(
    findActiveNavigationItem(navigation, "/app/users/example")?.id,
    "users",
  );
  assert.equal(
    findActiveNavigationItem(navigation, "/app/admin/audit")?.id,
    "audit",
  );
  assert.equal(
    findActiveNavigationItem(navigation, "/app/admin/deleted-items")?.id,
    "deleted-items",
  );
  assert.equal(
    findActiveNavigationItem(navigation, "/app/discoveries/types")?.id,
    "discovery-types",
  );
  assert.equal(
    findActiveNavigationItem(navigation, "/app/discoveries/areas/example")?.id,
    "discovery-areas",
  );
  assert.equal(
    findActiveNavigationItem(navigation, "/app/analytics"),
    null,
  );
});

test("Trail Routes use Area view permission and have their own active navigation item", () => {
  assert.ok(!visibleItemIds(["AREA_EDIT", "DISCOVERY_VIEW"]).includes("discovery-trail-routes"));
  const nav = buildNavigation(["DISCOVERY_VIEW", "AREA_VIEW"]);
  assert.equal(findActiveNavigationItem(nav, "/app/discoveries/trail-routes")?.id, "discovery-trail-routes");
});
