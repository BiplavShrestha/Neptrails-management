import { CURRENT_DISCOVERY_STATUSES } from "./discovery-workflow";
import { z } from "zod";

const SEARCH_MODES = ["auto", "fid", "phone", "text", "sourceFid"] as const;
const SORT_VALUES = [
  "updatedAt:desc",
  "createdAt:desc",
  "propertyName:asc",
  "name:asc",
  "status:asc",
  "fid:asc",
  "fid:desc",
  "onboardingLikelihood:desc",
] as const;
const DISCOVERY_STATUSES = CURRENT_DISCOVERY_STATUSES;

const uuidSchema = z.string().uuid();

export type DiscoveryListState = {
  page: number;
  search: string;
  searchDraft: string;
  searchMode: (typeof SEARCH_MODES)[number];
  onboardingLikelihood: string;
  typeId: string;
  areaId: string;
  areaIds: string[];
  areaAssignmentStatus: string;
  trailRouteId: string;
  status: string;
  sort: (typeof SORT_VALUES)[number];
};

export type DiscoveryListSearchParams = Record<
  string,
  string | string[] | undefined
>;

export const DEFAULT_DISCOVERY_LIST_STATE: DiscoveryListState = {
  page: 1,
  search: "",
  searchDraft: "",
  searchMode: "auto",
  onboardingLikelihood: "",
  typeId: "",
  areaId: "",
  areaIds: [],
  areaAssignmentStatus: "",
  trailRouteId: "",
  status: "",
  sort: "updatedAt:desc",
};

export function parseDiscoveryListState(
  input: DiscoveryListSearchParams | URLSearchParams,
): DiscoveryListState {
  const read = (key: string) => readSingleValue(input, key);
  const pageValue = Number(read("page"));
  const searchMode = read("searchMode");
  const onboardingLikelihood = read("onboardingLikelihood");
  const sort = read("sort");
  const status = read("status");
  const areaIds = validUuidList(read("areaIds") ?? read("areaId"));

  const search = (read("search") ?? "").trim().slice(0, 500);
  const searchDraftValue = read("searchDraft");

  return {
    page:
      Number.isSafeInteger(pageValue) && pageValue >= 1 && pageValue <= 100_000
        ? pageValue
        : DEFAULT_DISCOVERY_LIST_STATE.page,
    search,
    searchDraft:
      searchDraftValue === undefined
        ? search
        : searchDraftValue.slice(0, 500),
    searchMode: SEARCH_MODES.includes(searchMode as never)
      ? (searchMode as DiscoveryListState["searchMode"])
      : DEFAULT_DISCOVERY_LIST_STATE.searchMode,
    onboardingLikelihood: /^[1-5]$/.test(onboardingLikelihood ?? "")
      ? onboardingLikelihood!
      : "",
    typeId: validUuidOrEmpty(read("typeId")),
    areaId: areaIds[0] ?? "",
    areaIds,
    areaAssignmentStatus: ["DETECTING", "VERIFIED", "NEEDS_VERIFICATION", "UNASSIGNED"].includes(read("areaAssignmentStatus") ?? "")
      ? read("areaAssignmentStatus")!
      : "",
    trailRouteId: validUuidOrEmpty(read("trailRouteId")),
    status: DISCOVERY_STATUSES.includes(status as never) ? status! : "",
    sort: SORT_VALUES.includes(sort as never)
      ? (sort as DiscoveryListState["sort"])
      : DEFAULT_DISCOVERY_LIST_STATE.sort,
  };
}

export function discoveryListHref(state: DiscoveryListState): string {
  const params = new URLSearchParams();
  if (state.search) params.set("search", state.search.slice(0, 500));
  if (state.searchDraft !== state.search) {
    params.set("searchDraft", state.searchDraft.slice(0, 500));
  }
  if (state.searchMode !== DEFAULT_DISCOVERY_LIST_STATE.searchMode) {
    params.set("searchMode", state.searchMode);
  }
  if (state.onboardingLikelihood) {
    params.set("onboardingLikelihood", state.onboardingLikelihood);
  }
  if (state.typeId) params.set("typeId", state.typeId);
  const selectedAreaIds = state.areaIds.length ? state.areaIds : state.areaId ? [state.areaId] : [];
  if (selectedAreaIds.length === 1) params.set("areaId", selectedAreaIds[0]!);
  if (selectedAreaIds.length > 1) params.set("areaIds", selectedAreaIds.join(","));
  if (state.areaAssignmentStatus) params.set("areaAssignmentStatus", state.areaAssignmentStatus);
  if (state.trailRouteId) params.set("trailRouteId", state.trailRouteId);
  if (state.status) params.set("status", state.status);
  if (state.sort !== DEFAULT_DISCOVERY_LIST_STATE.sort) {
    params.set("sort", state.sort);
  }
  if (state.page !== DEFAULT_DISCOVERY_LIST_STATE.page) {
    params.set("page", String(state.page));
  }
  const query = params.toString();
  return `/app/discoveries${query ? `?${query}` : ""}`;
}

export function discoveryPageHref(
  pathname: string,
  returnTo: string,
  extra: Record<string, string> = {},
): string {
  const params = new URLSearchParams(extra);
  params.set("returnTo", normalizeDiscoveryListHref(returnTo));
  return `${pathname}?${params.toString()}`;
}

export function normalizeDiscoveryListHref(value: unknown): string {
  if (typeof value !== "string" || value.length > 2_048) {
    return "/app/discoveries";
  }

  try {
    const url = new URL(value, "http://discovery.local");
    if (
      url.origin !== "http://discovery.local" ||
      url.pathname !== "/app/discoveries"
    ) {
      return "/app/discoveries";
    }
    return discoveryListHref(parseDiscoveryListState(url.searchParams));
  } catch {
    return "/app/discoveries";
  }
}

function readSingleValue(
  input: DiscoveryListSearchParams | URLSearchParams,
  key: string,
): string | undefined {
  if (input instanceof URLSearchParams) return input.get(key) ?? undefined;
  const value = input[key];
  return Array.isArray(value) ? value[0] : value;
}

function validUuidOrEmpty(value: string | undefined): string {
  return uuidSchema.safeParse(value).success ? value! : "";
}

function validUuidList(value: string | undefined): string[] {
  if (!value) return [];
  const items = [...new Set(value.split(",").map((item) => item.trim()).filter(Boolean))];
  return items.length <= 20 && items.every((item) => uuidSchema.safeParse(item).success) ? items : [];
}
