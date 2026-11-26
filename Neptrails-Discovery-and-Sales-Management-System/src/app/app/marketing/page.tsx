import { MarketingWorkspace } from "@/components/marketing/marketing-workspace";
import { prisma } from "@/lib/db/prisma";
import { resolveAnalyticsDateRange } from "@/server/analytics/date-range";
import { requireAppSection } from "@/server/auth/page-access";
import { getMarketingOverview } from "@/server/marketing/marketing-overview";

export default async function MarketingPage() {
  const actor = await requireAppSection("marketing");
  const now = new Date();
  const initialData = await getMarketingOverview(prisma, actor, resolveAnalyticsDateRange({ preset: "last30" }, now), now);
  return <MarketingWorkspace key={actor.id} initialData={initialData} userId={actor.id} />;
}
