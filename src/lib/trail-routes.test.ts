import assert from "node:assert/strict";
import test from "node:test";
import { parseTrailRouteLines, trailRoutesSchema } from "./trail-routes";

test("route labels normalize whitespace and Unicode and deduplicate without guessing aliases", () => {
  assert.deepEqual(parseTrailRouteLines(" Annapurna   Circuit \r\nannapurna circuit\n\nABC\nAnnapurna Base Camp\nCafe\u0301\nCafé"), ["Annapurna Circuit", "ABC", "Annapurna Base Camp", "Café"]);
  assert.deepEqual(parseTrailRouteLines(" \n\t"), []);
  assert.deepEqual(trailRoutesSchema.parse(["मार्दी हिमाल", "Everest, lower route"]), ["मार्दी हिमाल", "Everest, lower route"]);
});

test("route validation rejects non-arrays, empty labels, oversized labels and too many routes", () => {
  for (const value of [null, "Annapurna", [null], [2], [" "], ["x".repeat(121)], ["bad\u0000name"], Array.from({ length: 21 }, (_, i) => `Route ${i}`)]) {
    assert.equal(trailRoutesSchema.safeParse(value).success, false);
  }
  assert.equal(trailRoutesSchema.safeParse(["x".repeat(120)]).success, true);
  assert.throws(() => parseTrailRouteLines("x".repeat(121)), /120 characters/);
});
