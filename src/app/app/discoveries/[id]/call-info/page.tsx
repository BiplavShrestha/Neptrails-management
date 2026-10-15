import { redirect } from "next/navigation";

import { DiscoveryCallInfo } from "@/components/discovery/discovery-call-info";
import { requireAppSection } from "@/server/auth/page-access";

export default async function CallInfoPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireAppSection("discoveries");
  if (!user.permissions.includes("DISCOVERY_VIEW")) redirect("/app/unauthorized");
  const { id } = await params;
  return <DiscoveryCallInfo discoveryId={id} canEdit={user.permissions.includes("DISCOVERY_EDIT")} permissions={user.permissions} actorId={user.id} />;
}
