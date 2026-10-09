import {
  PageContainer,
  PageHeader,
  PlaceholderState,
} from "@/components/app-shell/page-primitives";
import { requireAppSection } from "@/server/auth/page-access";

export default async function SalesPage() {
  await requireAppSection("sales");

  return (
    <PageContainer>
      <PageHeader
        description="The future workspace for outreach, follow-ups, claims, and onboarding activity."
        eyebrow="Operations"
        title="Sales"
      />
      <PlaceholderState
        description="Contact, task, and ownership workflows will be implemented in later tasks. No sample pipeline data is displayed."
        title="Sales workflow is not implemented yet"
      />
    </PageContainer>
  );
}
