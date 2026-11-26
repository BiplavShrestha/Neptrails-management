import { DiscoveryManagement } from "@/components/discovery/discovery-management";
import {
  discoveryListHref,
  parseDiscoveryListState,
  type DiscoveryListSearchParams,
} from "@/lib/discovery-list-state";
import { requireAppSection } from "@/server/auth/page-access";

export default async function DiscoveriesPage({
  searchParams,
}: {
  searchParams: Promise<DiscoveryListSearchParams>;
}) {
  const user = await requireAppSection("discoveries");
  const initialState = parseDiscoveryListState(await searchParams);
  return (
    <DiscoveryManagement
      key={discoveryListHref(initialState)}
      userId={user.id}
      permissions={user.permissions}
      initialState={initialState}
    />
  );
}
