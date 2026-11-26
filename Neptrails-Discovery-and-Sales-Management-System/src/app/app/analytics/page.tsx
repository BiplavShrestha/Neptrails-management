import { AnalyticsDashboard } from "@/components/analytics/analytics-dashboard";
import { prisma } from "@/lib/db/prisma";
import { resolveAnalyticsDateRange } from "@/server/analytics/date-range";
import { getOperationalAnalytics } from "@/server/analytics/operational-analytics";
import { requireAppSection } from "@/server/auth/page-access";

export default async function AnalyticsPage() {
  const actor = await requireAppSection("analytics");
  const range = resolveAnalyticsDateRange({ preset: "last30" });
  const initialData = await getOperationalAnalytics(prisma, actor, range);

  return <AnalyticsDashboard key={actor.id} initialData={initialData} userId={actor.id} />;
}
