import { redirect } from "next/navigation";

import { DiscoveryCallInfo } from "@/components/discovery/discovery-call-info";
import { normalizeDiscoveryListHref } from "@/lib/discovery-list-state";
import { requireAppSection } from "@/server/auth/page-access";

export default async function CallInfoPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ returnTo?: string | string[] }>;
}) {
  const user = await requireAppSection("discoveries");
  if (!user.permissions.includes("DISCOVERY_VIEW")) redirect("/app/unauthorized");
  const { id } = await params;
  const query = await searchParams;
  return <DiscoveryCallInfo discoveryId={id} listHref={normalizeDiscoveryListHref(query.returnTo)} canEdit={user.permissions.includes("DISCOVERY_EDIT")} permissions={user.permissions} actorId={user.id} />;
}
