import { z } from "zod";
import { DiscoveryManagement } from "@/components/discovery/discovery-management";
import { requireAppSection } from "@/server/auth/page-access";

export default async function DiscoveriesPage({ searchParams }: { searchParams: Promise<{ trailRouteId?: string }> }) {
  const user = await requireAppSection("discoveries");
  const parsed = z.string().uuid().safeParse((await searchParams).trailRouteId);
  return <DiscoveryManagement key={parsed.success ? parsed.data : "all"} permissions={user.permissions} initialTrailRouteId={parsed.success ? parsed.data : undefined} />;
}
