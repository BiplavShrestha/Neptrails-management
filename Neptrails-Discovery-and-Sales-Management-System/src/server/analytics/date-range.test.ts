import assert from "node:assert/strict";
import test from "node:test";

import { AuthError } from "@/server/auth/errors";

import { resolveAnalyticsDateRange } from "./date-range";
import { buildTimeSeries, calculatePercentage } from "./operational-analytics";

const NOW = new Date("2026-10-06T10:15:30.000Z");

test("analytics date range defaults to the last 30 UTC calendar days through now", () => {
  const range = resolveAnalyticsDateRange({}, NOW);
  assert.equal(range.preset, "last30");
  assert.equal(range.from.toISOString(), "2026-09-07T00:00:00.000Z");
  assert.equal(range.toExclusive.toISOString(), NOW.toISOString());
  assert.equal(range.bucketSize, "day");
  assert.equal(range.boundarySemantics, "UTC [from, toExclusive)");
});

test("analytics presets resolve deterministically in UTC", async (t) => {
  const cases = [
    ["last7", "2026-09-30T00:00:00.000Z", "day"],
    ["last90", "2026-07-09T00:00:00.000Z", "week"],
    ["thisYear", "2026-01-01T00:00:00.000Z", "month"],
  ] as const;
  for (const [preset, expectedFrom, expectedBucket] of cases) {
    await t.test(preset, () => {
      const range = resolveAnalyticsDateRange({ preset }, NOW);
      assert.equal(range.from.toISOString(), expectedFrom);
      assert.equal(range.toExclusive.toISOString(), NOW.toISOString());
      assert.equal(range.bucketSize, expectedBucket);
    });
  }
});

test("custom range treats both ISO dates as inclusive calendar dates", () => {
  const range = resolveAnalyticsDateRange(
    { preset: "custom", from: "2026-09-01", to: "2026-09-30" },
    NOW,
  );
  assert.equal(range.from.toISOString(), "2026-09-01T00:00:00.000Z");
  assert.equal(range.toExclusive.toISOString(), "2026-10-01T00:00:00.000Z");
  assert.equal(range.customFrom, "2026-09-01");
  assert.equal(range.customTo, "2026-09-30");
});

test("invalid, reversed, excessive, and mixed date range inputs are rejected", async (t) => {
  const cases: Record<string, unknown>[] = [
    { preset: "custom", from: "2026-02-30", to: "2026-03-01" },
    { preset: "custom", from: "2026-10-02", to: "2026-10-01" },
    { preset: "custom", from: "2025-01-01", to: "2026-01-02" },
    { preset: "custom", from: "2026-01-01" },
    { preset: "last7", from: "2026-01-01" },
    { preset: "all" },
    { preset: "last30", unexpected: "value" },
  ];
  for (const input of cases) {
    await t.test(JSON.stringify(input), () => {
      assert.throws(
        () => resolveAnalyticsDateRange(input, NOW),
        (error) => error instanceof AuthError && error.code === "VALIDATION_ERROR",
      );
    });
  }
});

test("custom ranges allow the documented 366-day maximum", () => {
  const range = resolveAnalyticsDateRange({
    preset: "custom",
    from: "2024-01-01",
    to: "2024-12-31",
  });
  assert.equal(range.bucketSize, "month");
});

test("time series includes the lower boundary and excludes the upper boundary", () => {
  const range = resolveAnalyticsDateRange({
    preset: "custom",
    from: "2026-10-01",
    to: "2026-10-02",
  });
  const result = buildTimeSeries(range, [
    { series: "contacts", occurredAt: new Date("2026-10-01T00:00:00.000Z") },
    { series: "contacts", occurredAt: new Date("2026-10-02T23:59:59.999Z") },
    { series: "contacts", occurredAt: new Date("2026-10-03T00:00:00.000Z") },
  ]);
  assert.deepEqual(result.buckets.map(({ values }) => values.contacts), [1, 1]);
});

test("percentage calculation rounds consistently and never returns NaN or Infinity", () => {
  assert.equal(calculatePercentage(1, 3), 33.3);
  assert.equal(calculatePercentage(2, 3), 66.7);
  assert.equal(calculatePercentage(0, 0), 0);
  assert.equal(calculatePercentage(1, 0), 0);
  assert.equal(Number.isFinite(calculatePercentage(1, 0)), true);
});
