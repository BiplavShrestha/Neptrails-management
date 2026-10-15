import type { CountBreakdown, OperationalAnalytics } from "@/server/analytics/analytics-types";

export const MARKETING_STAGES = ["DISCOVERED", "CONTACTED", "INTERESTED", "OWNERSHIP_REQUESTED", "OWNERSHIP_TAKEN", "ONBOARDING", "LISTED", "BOOKABLE"] as const;
export const MARKETING_PROSPECT_STATUSES = ["DISCOVERED", "CONTACTED", "FOLLOW_UP", "INTERESTED"] as const;
export const DAY_MS = 86_400_000;

export type MarketingSignals = {
  quality: {
    missingPhone: number; missingOwner: number; missingPropertyName: number;
    missingArea: number; missingTrailRoutes: number; missingType: number; staleRecords: number;
  };
  history: CountBreakdown[];
  likelihood: CountBreakdown[];
  trailRoutes: CountBreakdown[];
  areaRoutes: Array<{ routeKey: string; routeName: string; areaId: string | null; areaName: string | null; areaIsActive: boolean | null; count: number }>;
  warmWithoutTask: number | null;
  missingOutcomes: number | null;
  withoutSource: number | null;
  previousContacts: number | null;
  previousRange: { from: string; toExclusive: string };
  prospects: Array<{ id: string; fid: number; propertyName: string | null; name: string | null; status: string; onboardingLikelihood: number | null }>;
};
export type MarketingData = { analytics: OperationalAnalytics; signals: MarketingSignals | null };
export type MarketingInsight = { key: string; priority: "High" | "Medium"; title: string; evidence: string; action: string; measure: string };

// These are transparent operating rules, not AI judgments or causal forecasts.
export function buildMarketingInsights({ analytics: a, signals: s }: MarketingData): MarketingInsight[] {
  if (!s || !a.discoveries) return [];
  const insights: MarketingInsight[] = [];
  const add = (count: number | null | undefined, item: Omit<MarketingInsight, "evidence">, evidence: string) => {
    if (count != null && count > 0) insights.push({ ...item, evidence });
  };
  add(a.tasks?.overdue, { key: "overdue", priority: "High", title: "Close the follow-up gap", action: "Review overdue tasks with Sales before increasing outreach volume.", measure: "Overdue task count; completed follow-ups." }, `${a.tasks?.overdue} pending tasks are past their due time.`);
  add(s.warmWithoutTask, { key: "warm", priority: "High", title: "Give interested partners a next step", action: "Ask Sales to review Interested / Follow-Up properties and assign an appropriate next task.", measure: "Interested / Follow-Up properties without a pending task." }, `${s.warmWithoutTask} Interested / Follow-Up properties have no active pending task.`);
  add(s.quality.missingPhone, { key: "phone", priority: "High", title: "Complete contact information", action: "Review the contact directory and confirm numbers before considering outreach. A saved number is not marketing consent.", measure: "Properties without a recorded directory number." }, `${s.quality.missingPhone} of ${a.discoveries.active} properties have no recorded directory number.`);
  add(s.missingOutcomes, { key: "outcomes", priority: "Medium", title: "Record what happened in each conversation", action: "Use consistent Contact Log outcomes so Marketing can compare messages and objections. Do not infer outcomes from a transcript draft.", measure: "Contact Logs with an explicit outcome in the selected period." }, `${s.missingOutcomes} Contact Logs in this period have no outcome.`);
  add(s.withoutSource, { key: "sources", priority: "Medium", title: "Track where partners were discovered", action: "Record the verified discovery source. Introduce campaign IDs later before claiming channel conversion or ROI.", measure: "Properties with at least one Source record." }, `${s.withoutSource} properties have no Source record.`);
  add(s.quality.missingArea + s.quality.missingType, { key: "segments", priority: "Medium", title: "Improve audience segmentation", action: "Assign verified Type and Area values before tailoring messages by property category or location.", measure: "Unassigned Type and Area counts, measured separately." }, `${s.quality.missingArea} missing Area; ${s.quality.missingType} missing Type. The same property can appear in both counts.`);
  add(s.quality.missingTrailRoutes, { key: "routes", priority: "Medium", title: "Build trail-route coverage", action: "Confirm relevant trail routes with Sales and save each route on the property. Use Areas & Trail Routes to review coverage; do not infer routes from the address.", measure: "Properties with at least one recorded route; missing-route count." }, `${s.quality.missingTrailRoutes} of ${a.discoveries.active} properties have no trail route assigned. This means unknown, not that the property is off-trail.`);
  add(s.quality.staleRecords, { key: "stale", priority: "Medium", title: "Refresh older property information", action: "Review records not updated for 30 days. This is a data-freshness flag, not proof that no contact occurred.", measure: "Properties whose updatedAt is more than 30 days old." }, `${s.quality.staleRecords} properties have not been updated for more than 30 days.`);
  return insights;
}

export type MarketingScenarioInput = {
  horizonDays: number; volumeChangePercent: number;
  baselineResponsePercent: number | null; proposedResponsePercent: number | null;
};
export function calculateMarketingScenario(
  observedContacts: number, observedDays: number, input: MarketingScenarioInput,
) {
  if (!Number.isInteger(observedContacts) || observedContacts < 0 || !Number.isFinite(observedDays) || observedDays <= 0 ||
    ![7, 30, 90].includes(input.horizonDays) || !Number.isFinite(input.volumeChangePercent) ||
    input.volumeChangePercent < -100 || input.volumeChangePercent > 200 ||
    [input.baselineResponsePercent, input.proposedResponsePercent].some((rate) => rate !== null && (!Number.isFinite(rate) || rate < 0 || rate > 100))) {
    return null;
  }
  const baseline = observedContacts / observedDays * input.horizonDays;
  const proposed = baseline * (1 + input.volumeChangePercent / 100);
  return {
    baselineContacts: baseline,
    proposedContacts: proposed,
    baselineResponses: input.baselineResponsePercent === null ? null : baseline * input.baselineResponsePercent / 100,
    proposedResponses: input.proposedResponsePercent === null ? null : proposed * input.proposedResponsePercent / 100,
    limitedHistory: observedContacts < 20 || observedDays < 7,
  };
}

export function formatMarketingStatus(status: string) {
  const label = status.toLowerCase().replaceAll("_", " ");
  return label.charAt(0).toUpperCase() + label.slice(1) + (["VERIFIED", "PUBLISHED"].includes(status) ? " (legacy)" : "");
}
