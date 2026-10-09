import { AuditViewer } from "@/components/audit/audit-viewer";
import { requireAppSection } from "@/server/auth/page-access";

export default async function AuditPage() {
  await requireAppSection("audit");
  return <AuditViewer />;
}
