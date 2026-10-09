import { RoleManagement } from "@/components/roles/role-management";
import { requireAppSection } from "@/server/auth/page-access";

export default async function RolesPage() {
  await requireAppSection("roles");
  return <RoleManagement />;
}
