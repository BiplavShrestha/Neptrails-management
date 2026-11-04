import assert from "node:assert/strict";
import test from "node:test";

import type { Prisma } from "@prisma/client";

import { coordinateFingerprint } from "./nominatim";
import { isCurrentAreaDetectionResult, queueAreaDetection } from "./area-detection";

const coordinates = { latitude: 27.7172, longitude: 85.324 };

test("area detection freshness requires the same revision and coordinate fingerprint", () => {
  const expected = { coordinateHash: coordinateFingerprint(coordinates), locationRevision: 4 };

  assert.equal(isCurrentAreaDetectionResult(expected, { locationRevision: 4 }, coordinates), true);
  assert.equal(isCurrentAreaDetectionResult(expected, { locationRevision: 5 }, coordinates), false);
  assert.equal(isCurrentAreaDetectionResult(expected, { locationRevision: 4 }, { latitude: 27.7, longitude: 85.3 }), false);
  assert.equal(isCurrentAreaDetectionResult(expected, null, coordinates), false);
  assert.equal(isCurrentAreaDetectionResult(expected, { locationRevision: 4 }, null), false);
});

test("area detection queue reuses an active job for the same coordinates and revision", async () => {
  let created = false;
  let cancelled = false;
  const transaction = {
    discoveryAreaDetectionJob: {
      findFirst: async () => ({ id: "active-job" }),
      updateMany: async () => { cancelled = true; return { count: 0 }; },
      create: async () => { created = true; return { id: "new-job" }; },
    },
    discoveryAreaSuggestion: { updateMany: async () => ({ count: 0 }) },
  } as unknown as Prisma.TransactionClient;

  const result = await queueAreaDetection(transaction, {
    discoveryId: "discovery-1",
    coordinates,
    locationRevision: 4,
  });

  assert.equal(result.jobId, "active-job");
  assert.equal(result.created, false);
  assert.equal(result.coordinateHash, coordinateFingerprint(coordinates));
  assert.equal(cancelled, false);
  assert.equal(created, false);
});

test("area detection queue cancels obsolete queued work before creating a new job", async () => {
  const calls: string[] = [];
  const transaction = {
    discoveryAreaDetectionJob: {
      findFirst: async () => null,
      updateMany: async () => { calls.push("cancel"); return { count: 1 }; },
      create: async ({ data }: { data: { id: string; coordinateHash: string; locationRevision: number } }) => {
        calls.push("create");
        return { id: data.id };
      },
    },
    discoveryAreaSuggestion: { updateMany: async () => { calls.push("supersede"); return { count: 1 }; } },
  } as unknown as Prisma.TransactionClient;

  const result = await queueAreaDetection(transaction, {
    discoveryId: "discovery-1",
    coordinates,
    locationRevision: 5,
    requestedById: "user-1",
  });

  assert.equal(result.created, true);
  assert.deepEqual(calls, ["cancel", "supersede", "create"]);
});
