import { UserManagement } from "@/components/users/user-management";
import { requireAppSection } from "@/server/auth/page-access";

export default async function UsersPage() {
  const user = await requireAppSection("users");

  return (
    <UserManagement
      actorId={user.id}
      permissions={user.permissions}
    />
  );
}
