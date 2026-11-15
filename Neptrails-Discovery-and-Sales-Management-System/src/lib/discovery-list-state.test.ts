import assert from "node:assert/strict";
import test from "node:test";

import {
  DEFAULT_DISCOVERY_LIST_STATE,
  discoveryListHref,
  discoveryPageHref,
  normalizeDiscoveryListHref,
  parseDiscoveryListState,
} from "./discovery-list-state";

const TYPE_ID = "550e8400-e29b-41d4-a716-446655440000";
const AREA_ID = "550e8400-e29b-41d4-a716-446655440001";
const TRAIL_ROUTE_ID = "550e8400-e29b-41d4-a716-446655440002";

test("Discovery list state round-trips through a canonical URL", () => {
  const state = parseDiscoveryListState({
    page: "4",
    search: "  Mountain Lodge  ",
    searchMode: "text",
    onboardingLikelihood: "5",
    typeId: TYPE_ID,
    areaId: AREA_ID,
    trailRouteId: TRAIL_ROUTE_ID,
    status: "VERIFICATION_CONTACT",
    sort: "propertyName:asc",
  });

  const href = discoveryListHref(state);
  assert.equal(
    href,
    `/app/discoveries?search=Mountain+Lodge&searchMode=text&onboardingLikelihood=5&typeId=${TYPE_ID}&areaId=${AREA_ID}&trailRouteId=${TRAIL_ROUTE_ID}&status=VERIFICATION_CONTACT&sort=propertyName%3Aasc&page=4`,
  );
  assert.deepEqual(
    parseDiscoveryListState(new URL(href, "http://discovery.local").searchParams),
    state,
  );
});

test("invalid and unrecognized list values fall back safely", () => {
  assert.deepEqual(
    parseDiscoveryListState({
      page: "-1",
      searchMode: "sql",
      onboardingLikelihood: "9",
      typeId: "not-a-uuid",
      status: "ADMIN",
      sort: "password:desc",
    }),
    DEFAULT_DISCOVERY_LIST_STATE,
  );
});

test("unapplied search text is retained separately from the active search", () => {
  const state = parseDiscoveryListState({
    search: "Hotel",
    searchDraft: "Hotel in Pokhara",
  });
  const href = discoveryListHref(state);
  assert.equal(
    href,
    "/app/discoveries?search=Hotel&searchDraft=Hotel+in+Pokhara",
  );
  assert.equal(state.search, "Hotel");
  assert.equal(state.searchDraft, "Hotel in Pokhara");
});

test("return URLs are restricted to the canonical Discovery list", () => {
  const safeList = `/app/discoveries?search=Hotel&sort=fid%3Adesc&page=3`;
  assert.equal(normalizeDiscoveryListHref(safeList), safeList);
  assert.equal(
    normalizeDiscoveryListHref("/app/discoveries?search=Hotel&unknown=discarded"),
    "/app/discoveries?search=Hotel",
  );
  assert.equal(
    normalizeDiscoveryListHref("https://example.com/app/discoveries?page=3"),
    "/app/discoveries",
  );
  assert.equal(normalizeDiscoveryListHref("/app/users?page=3"), "/app/discoveries");

  const detailHref = discoveryPageHref(
    "/app/discoveries/discovery-id",
    safeList,
    { edit: "1" },
  );
  const detailUrl = new URL(detailHref, "http://discovery.local");
  assert.equal(detailUrl.searchParams.get("edit"), "1");
  assert.equal(detailUrl.searchParams.get("returnTo"), safeList);
});
