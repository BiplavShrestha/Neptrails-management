import { DiscoveryDetail } from "@/components/discovery/discovery-detail";
import { normalizeDiscoveryListHref } from "@/lib/discovery-list-state";
import { requireAppSection } from "@/server/auth/page-access";

type DiscoveryDetailPageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{
    edit?: string | string[];
    returnTo?: string | string[];
  }>;
};

export default async function DiscoveryDetailPage({
  params,
  searchParams,
}: DiscoveryDetailPageProps) {
  const user = await requireAppSection("discoveries");
  const { id } = await params;
  const query = await searchParams;
  return (
    <DiscoveryDetail
      discoveryId={id}
      listHref={normalizeDiscoveryListHref(query.returnTo)}
      permissions={user.permissions}
      startEditing={query.edit === "1"}
    />
  );
}
