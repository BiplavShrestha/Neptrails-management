import { DiscoveryAreaManagement } from "@/components/discovery/discovery-area-management";
import { requireAppSection } from "@/server/auth/page-access";

export default async function DiscoveryAreasPage() {
  const user = await requireAppSection("discoveryAreas");

  return <DiscoveryAreaManagement permissions={user.permissions} />;
}
