import { DataManagement } from "@/components/custom-data/data-management";
import { requireAppSection } from "@/server/auth/page-access";

export default async function DataManagementPage() {
  const actor = await requireAppSection("data");
  return <DataManagement permissions={actor.permissions} />;
}
