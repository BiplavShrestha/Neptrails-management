import { DiscoveryManagement } from "@/components/discovery/discovery-management";
import { requireAppSection } from "@/server/auth/page-access";

export default async function DiscoveriesPage() {
  const user = await requireAppSection("discoveries");
  return <DiscoveryManagement permissions={user.permissions} />;
}
