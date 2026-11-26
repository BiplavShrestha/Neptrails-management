import assert from "node:assert/strict";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { PrismaClient } from "@prisma/client";
import { buildNavigation } from "@/components/app-shell/navigation";
import { buildMarketingInsights, calculateMarketingScenario, DAY_MS, MARKETING_STAGES, type MarketingData } from "@/lib/marketing";
import { resolveAnalyticsDateRange, serializeAnalyticsRange } from "@/server/analytics/date-range";
import { getMarketingOverview, loadMarketingSignals, marketingObservedRange } from "@/server/marketing/marketing-overview";
import type { AuthUser } from "@/server/auth/types";
import { MarketingAudience, MarketingGeography, MarketingHandoffs, MarketingOverview, MarketingWorkspace } from "./marketing-workspace";
import { MarketingPlanner } from "./marketing-planner";

const now = new Date("2026-10-14T12:00:00Z");
const range = resolveAnalyticsDateRange({ preset: "last30" }, now);
const actor = (permissions: string[]): AuthUser => ({ id: "tester", name: "Tester", email: "test@example.invalid", phone: null, isActive: true, mustChangePassword: false, roles: [], permissions });
function fixture(): MarketingData {
  return {
    analytics: {
      generatedAt: now.toISOString(), range: serializeAnalyticsRange(range), overview: [],
      discoveries: { active: 12, createdInRange: 2, everContacted: 6, statusBreakdown: [{ key: "VERIFICATION_CONTACT", label: "Verification & Contact", status: "VERIFICATION_CONTACT", count: 4, shareOfActive: 33.33 }], typeBreakdown: [], areaBreakdown: [], transitionCount: 1, transitionsByNewStatus: [], transitionPairs: [] },
      contacts: { totalLogs: 30, uniqueDiscoveries: 6, contactMode: [{ key: "phone", label: "Phone", count: 30 }], attemptState: [], outcome: [] },
      tasks: { current: [], pending: 3, overdue: 2, createdInRange: 1, completedInRange: 0 }, claims: null, verifications: null, sources: { totalCurrentSources: 2, sourceTypes: [], semantics: "Current source records linked to active Discoveries; date-range independent." },
      timeSeries: { series: [], buckets: [{ start: range.from.toISOString(), label: "2026-09-15", values: { contacts: 30, discoveriesCreated: 2 } }] },
    },
    signals: {
      quality: { missingPhone: 1, missingOwner: 2, missingPropertyName: 0, missingArea: 1, missingTrailRoutes: 12, missingType: 0, staleRecords: 1 },
      trailRoutes: [], areaRoutes: [],
      history: MARKETING_STAGES.map((stage) => ({ key: stage, label: stage, count: stage === "VERIFICATION_CONTACT" ? 1 : 0 })), likelihood: [],
      warmWithoutTask: 2, missingOutcomes: 3, withoutSource: 4, previousContacts: 0,
      previousRange: { from: new Date(range.from.getTime() - (range.toExclusive.getTime() - range.from.getTime())).toISOString(), toExclusive: range.from.toISOString() }, prospects: [],
    },
  };
}
test("Marketing is under Workspace and requires Analytics permission, not a role name", () => {
  assert.equal(buildNavigation([]).flatMap((g) => g.items).some((i) => i.id === "marketing"), false);
  const group = buildNavigation(["ANALYTICS_VIEW"]).find((g) => g.id === "workspace")!;
  assert.equal(group.items.find((i) => i.id === "marketing")?.href, "/app/marketing");
});
test("Marketing rejects access and forced-password state before making any query", async () => {
  const client = new Proxy({}, { get() { throw new Error("Unexpected database access"); } }) as PrismaClient;
  await assert.rejects(getMarketingOverview(client, actor([]), range, now), /Permission is required/);
  await assert.rejects(getMarketingOverview(client, { ...actor(["ANALYTICS_VIEW"]), mustChangePassword: true }, range, now), /Password change/);
  assert.equal(await loadMarketingSignals(client, actor(["ANALYTICS_VIEW", "CONTACT_VIEW", "TASK_VIEW", "SOURCE_VIEW"]), range, now), null);
  const data = await getMarketingOverview(client, actor(["ANALYTICS_VIEW"]), range, now);
  assert.equal(data.signals, null);
  assert.equal(data.analytics.contacts, null);
});
test("signal queries gate child data, scope active parents and whitelist shortlist status", async () => {
  const countQueries: Array<Record<string, unknown>> = [];
  let prospectQuery: unknown;
  let qualitySql: { strings: string[]; values: unknown[] } | undefined;
  const client = {
    $queryRaw: async (sql: typeof qualitySql) => {
      if (sql!.strings.join("?").includes('AS "routeKey"')) {
        assert.match(sql!.strings.join("?"), /COUNT\(DISTINCT d.id\)/);
        assert.match(sql!.strings.join("?"), /d\."deletedAt" IS NULL/);
        return [{ routeKey: "route a", routeName: "Route A", areaId: null, areaName: null, areaIsActive: null, count: 2 }, { routeKey: "route a", routeName: "route a", areaId: "area1", areaName: "Area 1", areaIsActive: false, count: 1 }];
      }
      qualitySql = sql; return [fixture().signals!.quality];
    },
    discovery: { count: async (args: Record<string, unknown>) => { countQueries.push(args); return 1; }, groupBy: async () => [{ onboardingLikelihood: 4, _count: { _all: 2 } }], findMany: async (args: unknown) => { prospectQuery = args; return []; } },
    contactLog: new Proxy({}, { get() { throw new Error("Contact data leaked"); } }),
  } as unknown as PrismaClient;
  const data = await loadMarketingSignals(client, actor(["ANALYTICS_VIEW", "DISCOVERY_VIEW"]), range, now);
  assert.equal(data!.warmWithoutTask, null); assert.equal(data!.missingOutcomes, null); assert.equal(data!.withoutSource, null); assert.equal(data!.previousContacts, null);
  assert.equal(countQueries.length, MARKETING_STAGES.length);
  for (const args of countQueries) assert.equal((args.where as { deletedAt: unknown }).deletedAt, null);
  assert.match(JSON.stringify(prospectQuery), /"take":10/);
  assert.match(JSON.stringify(prospectQuery), /"status":\{"in":\["DISCOVERED","VERIFICATION_CONTACT","OWNERSHIP_CLAIM"\]\}/);
  assert.equal(data!.likelihood.find((x) => x.key === "4")!.count, 2);
  assert.deepEqual(data!.trailRoutes, [{ key: "route a", label: "Route A", count: 3 }]);
  assert.deepEqual(qualitySql!.values, [new Date(now.getTime() - 30 * DAY_MS), "DISCOVERED", "VERIFICATION_CONTACT", "OWNERSHIP_CLAIM", "MAKING_BOOKABLE"]);
  assert.match(qualitySql!.strings.join("?"), /d\."deletedAt" IS NULL/);
});
test("future-only ranges fail and partially future ranges use elapsed time", () => {
  assert.throws(() => marketingObservedRange(resolveAnalyticsDateRange({ preset: "custom", from: "2026-10-15", to: "2026-10-16" }, now), now), /elapsed time/);
  const capped = marketingObservedRange(resolveAnalyticsDateRange({ preset: "custom", from: "2026-10-13", to: "2026-10-20" }, now), now);
  assert.equal(capped.toExclusive.toISOString(), now.toISOString());
  assert.equal((capped.toExclusive.getTime() - capped.from.getTime()) / DAY_MS, 1.5);
});
test("scenario keeps unknown rates unknown, zero as zero, and never changes input", () => {
  const input = { horizonDays: 30, volumeChangePercent: 50, baselineResponsePercent: null, proposedResponsePercent: 20 };
  const before = structuredClone(input);
  assert.deepEqual(calculateMarketingScenario(100, 10, input), { baselineContacts: 300, proposedContacts: 450, baselineResponses: null, proposedResponses: 90, limitedHistory: false });
  assert.deepEqual(input, before);
  const zero = calculateMarketingScenario(0, 30, { ...input, baselineResponsePercent: 0 })!;
  assert.equal(zero.baselineResponses, 0); assert.equal(zero.baselineContacts, 0); assert.equal(zero.limitedHistory, true);
});
test("scenario validates bounds and flags limited history", () => {
  const input = { horizonDays: 30, volumeChangePercent: 0, baselineResponsePercent: null, proposedResponsePercent: null };
  for (const invalid of [{ horizonDays: 0 }, { volumeChangePercent: NaN }, { volumeChangePercent: -101 }, { volumeChangePercent: 201 }, { baselineResponsePercent: -1 }, { proposedResponsePercent: Infinity }, { proposedResponsePercent: 101 }]) assert.equal(calculateMarketingScenario(50, 10, { ...input, ...invalid }), null);
  assert.equal(calculateMarketingScenario(50, 0, input), null);
  assert.equal(calculateMarketingScenario(-1, 10, input), null);
  assert.equal(calculateMarketingScenario(2, 2, input)!.limitedHistory, true);
  assert.equal(calculateMarketingScenario(20, 7, input)!.limitedHistory, false);
  assert.equal(calculateMarketingScenario(50, 10, { ...input, volumeChangePercent: -100 })!.proposedContacts, 0);
});
test("insights have count evidence and actions without inferring hidden data", () => {
  const data = fixture();
  const before = structuredClone(data);
  assert.equal(buildMarketingInsights(data)[0].key, "overdue");
  assert.ok(buildMarketingInsights(data).every((i) => i.evidence && i.action && i.measure));
  assert.deepEqual(data, before);
  data.analytics.tasks = null; data.signals!.warmWithoutTask = null; data.signals!.missingOutcomes = null; data.signals!.withoutSource = null;
  assert.ok(buildMarketingInsights(data).every((i) => !["warm", "outcomes", "sources", "overdue"].includes(i.key)));
});
test("workspace shows restoration feedback and overview keeps stages distinct from conversion", () => {
  const loading = renderToStaticMarkup(<MarketingWorkspace initialData={fixture()} userId="tester" />);
  assert.match(loading, /Restoring Marketing view/);
  const html = renderToStaticMarkup(<MarketingOverview data={fixture()} />);
  for (const text of ["30", "Not a conversion funnel", "manually recorded internal states"]) assert.ok(html.includes(text), text);
});
test("audience and forecast respect missing permissions and do not invent data", () => {
  const data = fixture(); data.analytics.contacts = null; data.analytics.sources = null; data.analytics.tasks = null;
  const html = renderToStaticMarkup(<><MarketingAudience data={data} /><MarketingPlanner data={data} /><MarketingOverview data={data} /></>);
  assert.match(html, /CONTACT_VIEW/); assert.match(html, /SOURCE_VIEW/); assert.match(html, /TASK_VIEW/);
  assert.doesNotMatch(html, /Hypothetical response events|Phone<\/span>/);
});
test("planner labels assumptions, zero-baseline change, unpersisted draft and no sending", () => {
  const html = renderToStaticMarkup(<MarketingPlanner data={fixture()} />);
  for (const text of ["Unknown — enter an assumption", "Percentage growth is unavailable", "not a trained forecast", "Nothing is sent", "resets when you leave this tab", "not unique partners"]) assert.ok(html.includes(text), text);
});
test("handoff roadmap does not claim AI agents or Support are implemented", () => {
  const html = renderToStaticMarkup(<MarketingHandoffs />);
  for (const text of ["not a deployed autonomous AI-agent team", "Support · planned handoff", "still need implementation", "These capabilities are planned"]) assert.ok(html.includes(text));
});

test("geography presents honest empty states and overlapping multi-route coverage", () => {
  const data = fixture();
  data.signals!.quality.missingArea = 12;
  const empty = renderToStaticMarkup(<MarketingGeography data={data} />);
  for (const text of ["No Area assignments yet", "No Trail Route assignments yet", "12 of 12 unassigned", "not evidence of low demand", "No example route data"]) assert.ok(empty.includes(text), text);
  data.signals!.quality.missingTrailRoutes = 10;
  data.signals!.trailRoutes = [{ key: "a", label: "Route A", count: 2 }, { key: "b", label: "Route B", count: 1 }];
  data.signals!.areaRoutes = [{ routeKey: "a", routeName: "Route A", areaId: null, areaName: null, areaIsActive: null, count: 2 }];
  const assigned = renderToStaticMarkup(<MarketingGeography data={data} />);
  for (const text of ["2 shared routes with assigned properties", "Area not assigned", "adding the bars can exceed", "Route names come from", "10 of 12 unassigned"]) assert.ok(assigned.includes(text), text);
  data.signals = null;
  assert.equal(renderToStaticMarkup(<MarketingGeography data={data} />), "");
});
