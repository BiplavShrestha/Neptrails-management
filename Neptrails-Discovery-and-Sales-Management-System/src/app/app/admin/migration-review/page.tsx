import { redirect } from "next/navigation";
import { canReviewWorkflowMigration } from "@/lib/discovery-workflow";
import { requireAppUser } from "@/server/auth/page-access";
import { WorkflowMigrationReview } from "@/components/discovery/workflow-migration-review";
export default async function MigrationReviewPage({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  const actor = await requireAppUser();
  if (!canReviewWorkflowMigration(actor)) redirect("/app/unauthorized");
  const { state } = await searchParams;
  const initialState = state === "EXCLUDED" || state === "REVIEWED" || state === "AUTOMATIC" ? state : "PENDING";
  return <WorkflowMigrationReview initialState={initialState} key={actor.id} userId={actor.id} />;
}
