import { DiscoveryTypeManagement } from "@/components/discovery/discovery-type-management";
import { requireAppSection } from "@/server/auth/page-access";

export default async function DiscoveryTypesPage() {
  const user = await requireAppSection("discoveryTypes");

  return <DiscoveryTypeManagement permissions={user.permissions} />;
}
