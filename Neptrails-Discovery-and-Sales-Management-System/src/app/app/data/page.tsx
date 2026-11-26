import { DataManagement } from "@/components/custom-data/data-management";
import { requireAppSection } from "@/server/auth/page-access";

export default async function DataManagementPage() {
  const actor = await requireAppSection("data");
  return <DataManagement key={actor.id} permissions={actor.permissions} userId={actor.id} />;
}
