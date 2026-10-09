import { OperationalDashboard } from "@/components/analytics/operational-dashboard";
import { prisma } from "@/lib/db/prisma";
import { getDashboardData } from "@/server/analytics/dashboard";
import { requireAppSection } from "@/server/auth/page-access";

export default async function DashboardPage() {
  const actor = await requireAppSection("dashboard");
  const data = await getDashboardData(prisma, actor);

  return <OperationalDashboard data={data} />;
}
