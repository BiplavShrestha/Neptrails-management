import { DiscoveryTrailRouteManagement } from "@/components/discovery/discovery-trail-route-management";
import { requireAppSection } from "@/server/auth/page-access";

export default async function DiscoveryTrailRoutesPage() {
  const user = await requireAppSection("discoveryTrailRoutes");

  return <DiscoveryTrailRouteManagement key={user.id} permissions={user.permissions} userId={user.id} />;
}
