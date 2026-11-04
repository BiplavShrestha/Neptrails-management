import assert from "node:assert/strict";
import test from "node:test";

import { getNextNominatimRequestAt } from "./nominatim-rate-limit";

const NOW = new Date("2026-11-01T00:00:00.000Z");

test("rate gate enforces one request per second for every configured service", () => {
  const next = getNextNominatimRequestAt({
    now: NOW,
    recentRequestTimes: [new Date(NOW.getTime() - 250)],
    isPublicService: false,
    suspendedUntil: null,
  });
  assert.equal(next.getTime(), NOW.getTime() + 750);
});

test("public service gate allows at most four requests in the trailing minute", () => {
  const next = getNextNominatimRequestAt({
    now: NOW,
    recentRequestTimes: [
      new Date(NOW.getTime() - 59_000),
      new Date(NOW.getTime() - 45_000),
      new Date(NOW.getTime() - 30_000),
      new Date(NOW.getTime() - 10_000),
    ],
    isPublicService: true,
    suspendedUntil: null,
  });
  assert.equal(next.getTime(), NOW.getTime() + 1_000);
});

test("provider suspension is honored after Retry-After", () => {
  const suspension = new Date(NOW.getTime() + 15 * 60_000);
  const next = getNextNominatimRequestAt({
    now: NOW,
    recentRequestTimes: [],
    isPublicService: true,
    suspendedUntil: suspension,
  });
  assert.equal(next.getTime(), suspension.getTime());
});
