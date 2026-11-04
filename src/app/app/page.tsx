import { CombinedDashboard } from "@/components/analytics/combined-dashboard";
import { canReviewWorkflowMigration } from "@/lib/discovery-workflow";
import { requireAppSection } from "@/server/auth/page-access";

export default async function DashboardPage() {
  const actor = await requireAppSection("dashboard");
  return <CombinedDashboard canViewStaff={actor.permissions.includes("ANALYTICS_VIEW") && actor.permissions.includes("ANALYTICS_STAFF_VIEW")} canViewMigration={canReviewWorkflowMigration(actor)} />;
}
