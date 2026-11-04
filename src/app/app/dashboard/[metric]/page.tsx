import { notFound, redirect } from "next/navigation";
import { z } from "zod";

import { DashboardDrilldown } from "@/components/analytics/dashboard-drilldown";
import { prisma } from "@/lib/db/prisma";
import { requireAppSection } from "@/server/auth/page-access";
import {
  dashboardDrilldownPermissions,
  getDashboardDrilldown,
  isDashboardDrilldownKey,
} from "@/server/analytics/dashboard-drilldown";

const pageSchema = z.coerce.number().int().min(1).max(100_000);

export default async function DashboardMetricPage({
  params,
  searchParams,
}: {
  params: Promise<{ metric: string }>;
  searchParams: Promise<{ page?: string | string[] }>;
}) {
  const actor = await requireAppSection("dashboard");
  const { metric } = await params;
  if (!isDashboardDrilldownKey(metric)) notFound();

  if (
    dashboardDrilldownPermissions(metric).some(
      (permission) => !actor.permissions.includes(permission),
    )
  ) {
    redirect("/app/unauthorized");
  }

  const query = await searchParams;
  const parsedPage = pageSchema.safeParse(query.page);
  const page = parsedPage.success ? parsedPage.data : 1;
  const data = await getDashboardDrilldown(prisma, actor, metric, page);

  return <DashboardDrilldown data={data} metric={metric} />;
}
