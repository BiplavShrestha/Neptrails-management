import type {
  AreaLocation,
  DiscoveryAreaSummary,
} from "./area-tree";

export type DiscoveryTypeFormValues = {
  name: string;
  slug: string;
  description: string | null;
};

export function getDiscoveryTypeChanges(
  initial: DiscoveryTypeFormValues,
  values: DiscoveryTypeFormValues,
): Partial<DiscoveryTypeFormValues> {
  const changes: Partial<DiscoveryTypeFormValues> = {};
  if (values.name !== initial.name) changes.name = values.name;
  if (values.slug !== initial.slug) changes.slug = values.slug;
  if (values.description !== initial.description) {
    changes.description = values.description;
  }
  return changes;
}

export type DiscoveryAreaFormValues = {
  name: string;
  slug: string;
  areaType: string | null;
  description: string | null;
  parentId: string | null;
  location: AreaLocation | null;
};

export function getDiscoveryAreaChanges(
  initial: Pick<
    DiscoveryAreaSummary,
    "name" | "slug" | "areaType" | "description" | "parentId" | "location"
  >,
  values: DiscoveryAreaFormValues,
): Partial<DiscoveryAreaFormValues> {
  const changes: Partial<DiscoveryAreaFormValues> = {};
  if (values.name !== initial.name) changes.name = values.name;
  if (values.slug !== initial.slug) changes.slug = values.slug;
  if (values.areaType !== initial.areaType) changes.areaType = values.areaType;
  if (values.description !== initial.description) {
    changes.description = values.description;
  }
  if (values.parentId !== initial.parentId) changes.parentId = values.parentId;
  if (!locationsEqual(values.location, initial.location)) {
    changes.location = values.location;
  }
  return changes;
}

function locationsEqual(
  left: AreaLocation | null,
  right: AreaLocation | null,
): boolean {
  if (left === null || right === null) return left === right;
  return left.latitude === right.latitude && left.longitude === right.longitude;
}
