export type AreaLocation = {
  latitude: number;
  longitude: number;
};

export type AreaParentSummary = {
  id: string;
  name: string;
  slug: string;
  isActive: boolean;
};

export type DiscoveryAreaSummary = {
  id: string;
  name: string;
  nameNe?: string | null;
  slug: string;
  areaType: string | null;
  description: string | null;
  geographicContext?: string | null;
  nameSource?: string;
  reviewStatus?: string;
  reviewedAt?: string | null;
  osmType?: string | null;
  osmId?: string | null;
  archivedAt?: string | null;
  archiveReason?: string | null;
  mergedIntoId?: string | null;
  parentId: string | null;
  parent: AreaParentSummary | null;
  location: AreaLocation | null;
  hasBoundary?: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

export type DiscoveryAreaTreeNode = DiscoveryAreaSummary & {
  children: DiscoveryAreaTreeNode[];
};

export type FlatAreaNode = {
  area: DiscoveryAreaTreeNode;
  depth: number;
};

export function flattenAreaTree(
  roots: readonly DiscoveryAreaTreeNode[],
): FlatAreaNode[] {
  const result: FlatAreaNode[] = [];
  const visited = new Set<string>();

  function visit(area: DiscoveryAreaTreeNode, depth: number) {
    if (visited.has(area.id)) return;
    visited.add(area.id);
    result.push({ area, depth });
    area.children.forEach((child) => visit(child, depth + 1));
  }

  roots.forEach((root) => visit(root, 0));
  return result;
}

export function collectDescendantIds(
  roots: readonly DiscoveryAreaTreeNode[],
  areaId: string,
): Set<string> {
  const descendants = new Set<string>();
  const allNodes = flattenAreaTree(roots);
  const current = allNodes.find(({ area }) => area.id === areaId)?.area;

  if (!current) return descendants;

  function visit(area: DiscoveryAreaTreeNode) {
    for (const child of area.children) {
      if (child.id === areaId || descendants.has(child.id)) continue;
      descendants.add(child.id);
      visit(child);
    }
  }

  visit(current);
  return descendants;
}

export function getValidParentCandidates(
  roots: readonly DiscoveryAreaTreeNode[],
  currentAreaId?: string,
): FlatAreaNode[] {
  const excludedIds = currentAreaId
    ? collectDescendantIds(roots, currentAreaId)
    : new Set<string>();

  if (currentAreaId) excludedIds.add(currentAreaId);

  return flattenAreaTree(roots).filter(
    ({ area }) => area.isActive && !excludedIds.has(area.id),
  );
}
