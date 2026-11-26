import { RoleManagement } from "@/components/roles/role-management";
import { requireAppSection } from "@/server/auth/page-access";

export default async function RolesPage() {
  const user = await requireAppSection("roles");
  return <RoleManagement key={user.id} userId={user.id} />;
}
