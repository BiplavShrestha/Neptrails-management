import { AuditViewer } from "@/components/audit/audit-viewer";
import { requireAppSection } from "@/server/auth/page-access";

export default async function AuditPage() {
  const user = await requireAppSection("audit");
  return <AuditViewer key={user.id} userId={user.id} />;
}
