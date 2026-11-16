// Display labels only. API/database keys and existing source values stay stable.
export const DISCOVERY_FIELD_LABELS = {
  propertyName: "Property Name",
  name: "Detail",
  ownerContactName: "Owner Name",
  address: "Address",
  details: "Business Details",
} as const;

export const ONBOARDING_LEVELS = [
  { value: 1, label: "Very low" },
  { value: 2, label: "Low" },
  { value: 3, label: "Medium" },
  { value: 4, label: "High" },
  { value: 5, label: "Very high" },
] as const;

export function onboardingLabel(value: number | null): string {
  const level = ONBOARDING_LEVELS.find((level) => level.value === value);
  return level ? `${level.value}/5 · ${level.label}` : "Not assessed";
}

export const IMAGE_COLLECTIONS = ["photos", "discoveryListingImages", "informationImages"] as const;
export type ImageCollection = (typeof IMAGE_COLLECTIONS)[number];

export function discoveryImageUrl(id: string, collection: ImageCollection, index: number, size: "thumb" | "preview" = "thumb") {
  return `/api/discoveries/${encodeURIComponent(id)}/images/${collection}/${index}?size=${size}`;
}

// Only local, reviewed image references are rendered. Unknown legacy JSON stays intact.
export function localImageReference(value: unknown): string | null {
  const reference = typeof value === "string" ? value
    : value && typeof value === "object" && "url" in value ? value.url : null;
  if (typeof reference !== "string" || reference.length > 2_000 || !reference.startsWith("Photos/")) return null;
  if (reference.includes("\\") || /[\u0000-\u001f\u007f]/.test(reference)) return null;
  if (reference.split("/").some((part) => !part || part === "." || part === "..")) return null;
  return /\.(?:jpe?g|png)$/i.test(reference) ? reference : null;
}

export function firstDiscoveryImage(record: Record<ImageCollection, unknown>): { collection: ImageCollection; index: number } | null {
  // Information documents are shown in their own detail gallery, never as list covers.
  const information = new Set(Array.isArray(record.informationImages) ? record.informationImages.map(localImageReference).filter(Boolean) : []);
  for (const collection of ["discoveryListingImages", "photos"] as const) {
    const entries = record[collection];
    if (!Array.isArray(entries)) continue;
    const index = entries.findIndex((entry) => {
      const reference = localImageReference(entry);
      return reference !== null && !information.has(reference);
    });
    if (index !== -1) return { collection, index };
  }
  return null;
}
