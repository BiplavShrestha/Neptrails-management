import assert from "node:assert/strict";
import test from "node:test";

import {
  buildGlobalDiscoverySearchUrl,
  buildGlobalDiscoverySearchUrls,
  canRunGlobalDiscoverySearch,
  normalizeGlobalDiscoverySearch,
} from "./global-discovery-search";

test("global Discovery search normalizes surrounding and repeated whitespace", () => {
  assert.equal(normalizeGlobalDiscoverySearch("  Hotel   Annapurna  "), "Hotel Annapurna");
});

test("global Discovery search waits for at least two normalized characters", () => {
  assert.equal(canRunGlobalDiscoverySearch("  a  "), false);
  assert.equal(canRunGlobalDiscoverySearch("  ab  "), true);
  assert.equal(buildGlobalDiscoverySearchUrl("a"), null);
});

test("global Discovery search uses the protected whitelisted list query", () => {
  const url = buildGlobalDiscoverySearchUrl("  4564 ");
  assert.ok(url);
  const parsed = new URL(url, "http://localhost");

  assert.equal(parsed.pathname, "/api/discoveries");
  assert.equal(parsed.searchParams.get("search"), "4564");
  assert.equal(parsed.searchParams.get("searchMode"), "auto");
  assert.equal(parsed.searchParams.get("pageSize"), "8");
  assert.equal(parsed.searchParams.get("sortBy"), "updatedAt");
  assert.equal(parsed.searchParams.get("sortOrder"), "desc");
});

test("numeric-looking global searches also use the dedicated phone and source-ID modes", () => {
  const urls = buildGlobalDiscoverySearchUrls("9846000000");
  assert.deepEqual(
    urls.map((url) => new URL(url, "http://localhost").searchParams.get("searchMode")),
    ["auto", "phone", "sourceFid"],
  );
  assert.deepEqual(
    buildGlobalDiscoverySearchUrls("Annapurna").map((url) =>
      new URL(url, "http://localhost").searchParams.get("searchMode"),
    ),
    ["auto"],
  );
});
