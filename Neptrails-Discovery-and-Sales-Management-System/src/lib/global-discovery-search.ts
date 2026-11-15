const MINIMUM_GLOBAL_SEARCH_LENGTH = 2;

export function normalizeGlobalDiscoverySearch(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

export function canRunGlobalDiscoverySearch(value: string): boolean {
  return normalizeGlobalDiscoverySearch(value).length >= MINIMUM_GLOBAL_SEARCH_LENGTH;
}

export function buildGlobalDiscoverySearchUrl(
  value: string,
  searchMode: "auto" | "phone" | "sourceFid" = "auto",
): string | null {
  const search = normalizeGlobalDiscoverySearch(value);
  if (search.length < MINIMUM_GLOBAL_SEARCH_LENGTH) return null;

  const query = new URLSearchParams({
    page: "1",
    pageSize: "8",
    search,
    searchMode,
    sortBy: "updatedAt",
    sortOrder: "desc",
  });

  return `/api/discoveries?${query.toString()}`;
}

export function buildGlobalDiscoverySearchUrls(value: string): string[] {
  const search = normalizeGlobalDiscoverySearch(value);
  if (search.length < MINIMUM_GLOBAL_SEARCH_LENGTH) return [];

  const modes: Array<"auto" | "phone" | "sourceFid"> = /\d/.test(search)
    ? ["auto", "phone", "sourceFid"]
    : ["auto"];
  return modes.flatMap((mode) => {
    const url = buildGlobalDiscoverySearchUrl(search, mode);
    return url ? [url] : [];
  });
}
