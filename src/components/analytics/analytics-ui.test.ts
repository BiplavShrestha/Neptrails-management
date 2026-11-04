import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import * as analyticsRoute from "@/app/api/analytics/overview/route";
import * as dashboardRoute from "@/app/api/dashboard/route";
import { buildNavigation } from "@/components/app-shell/navigation";
import { canAccessAppSection } from "@/server/auth/page-access";

const ROOT = process.cwd();

test("Analytics page and navigation require ANALYTICS_VIEW without a Role-name bypass", () => {
  assert.equal(canAccessAppSection({ permissions: [] }, "analytics"), false);
  assert.equal(
    canAccessAppSection({ permissions: ["ANALYTICS_VIEW"] }, "analytics"),
    true,
  );
  assert.equal(
    buildNavigation([])
      .flatMap(({ items }) => items)
      .some(({ id }) => id === "analytics"),
    false,
  );
  assert.equal(
    buildNavigation(["ANALYTICS_VIEW"])
      .flatMap(({ items }) => items)
      .some(({ id }) => id === "analytics"),
    true,
  );
});

test("Analytics page and API both use server-side authenticated guards", () => {
  const page = read("src/app/app/analytics/page.tsx");
  const api = read("src/app/api/analytics/overview/route.ts");
  assert.match(page, /requireAppSection\("analytics"\)/);
  assert.match(page, /getOperationalAnalytics/);
  assert.match(api, /getAuthenticatedRequestUser/);
  assert.match(api, /getOperationalAnalytics/);
  assert.match(api, /resolveAnalyticsDateRange/);
});

test("Dashboard and Analytics APIs reject unauthenticated requests", async () => {
  const [dashboardResponse, analyticsResponse] = await Promise.all([
    dashboardRoute.GET(new Request("https://example.test/api/dashboard")),
    analyticsRoute.GET(
      new Request("https://example.test/api/analytics/overview?preset=last30"),
    ),
  ]);
  assert.equal(dashboardResponse.status, 401);
  assert.equal(analyticsResponse.status, 401);
  assert.equal((await dashboardResponse.json()).error.code, "NOT_AUTHENTICATED");
  assert.equal((await analyticsResponse.json()).error.code, "NOT_AUTHENTICATED");
});

test("Dashboard and analytics UIs label Ever Contacted and distinguish current state from events", () => {
  const dashboard = read("src/components/analytics/operational-dashboard.tsx");
  const analytics = read("src/components/analytics/analytics-dashboard.tsx");
  assert.match(dashboard, /Ever Contacted/);
  assert.match(dashboard, /at least one Contact Log/);
  assert.match(analytics, /Current-state panels are independent of this range/);
  assert.match(analytics, /attempt state and feedback remain separate/);
  assert.match(analytics, /requestedAt/);
  assert.match(analytics, /reviewedAt/);
  assert.match(analytics, /verifiedAt/);
});

test("charts expose labels and numeric values with accessible list or table representations", () => {
  const visuals = read("src/components/analytics/analytics-visuals.tsx");
  const analytics = read("src/components/analytics/analytics-dashboard.tsx");
  assert.match(visuals, /<ul aria-label="Chart data"/);
  assert.match(visuals, /item\.label/);
  assert.match(visuals, /item\.count\.toLocaleString/);
  assert.match(analytics, /<table/);
  assert.match(analytics, /<caption className="sr-only"/);
  assert.match(analytics, /bucket\.values\[series\.key\] \?\? 0/);
});

test("zero-data empty states and real API-backed date filtering are present", () => {
  const dashboard = read("src/components/analytics/operational-dashboard.tsx");
  const analytics = read("src/components/analytics/analytics-dashboard.tsx");
  assert.match(dashboard, /No Discovery data yet/);
  assert.match(dashboard, /No pending Tasks with due dates/);
  assert.match(analytics, /No Contacts in this period/);
  assert.match(analytics, /No dated operational events/);
  assert.match(analytics, /\/api\/analytics\/overview\?\$\{appliedQuery\}/);
  assert.doesNotMatch(`${dashboard}\n${analytics}`, /demo revenue|sample values|fake data/i);
});

test("dashboard attempt cards open their filtered contact-attempt lists", () => {
  const dashboard = read("src/components/analytics/operational-dashboard.tsx");
  const drilldown = read("src/components/analytics/dashboard-drilldown.tsx");
  assert.match(dashboard, /label: "No Answer Attempts"[\s\S]*?href: "\/app\/dashboard\/noAnswerAttempts"/);
  assert.match(dashboard, /label: "Wrong Number Attempts"[\s\S]*?href: "\/app\/dashboard\/wrongNumberAttempts"/);
  for (const label of ["Discovery", "Phone", "Attempt State", "Contacted By", "Date/Time", "Remarks"]) {
    assert.match(drilldown, new RegExp(`<th className=\\"px-4 py-3\\">${label}</th>`));
  }
  assert.match(drilldown, /href=\{`\/app\/discoveries\/\$\{record\.discovery\.id\}`\}/);
  assert.match(drilldown, /Open discovery/);
});

function read(path: string) {
  return readFileSync(join(ROOT, path), "utf8");
}
