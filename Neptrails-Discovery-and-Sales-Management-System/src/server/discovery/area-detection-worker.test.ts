import assert from "node:assert/strict";
import test from "node:test";
import type { PrismaClient } from "@prisma/client";

import { processNextAreaDetectionJob } from "./area-detection-worker";
import { areaGeocodeCacheKey, coordinateFingerprint, getNominatimConfig, localityIdentityKey, parseNominatimLocality } from "./nominatim";

const coordinates = { latitude: 28.21, longitude: 83.98 };
const response = { osm_type: "way", osm_id: 123, addresstype: "road", name: "Nearby road",
  address: { neighbourhood: "Lakeside", city: "Pokhara", county: "Kaski", country_code: "np" } };

type Write = { data: Record<string, unknown> };

function fixture(options: { oldNegativeCache?: boolean; previousArea?: boolean; manualArea?: boolean; reuseArea?: boolean; staleDuringRequest?: boolean } = {}) {
  const config = getNominatimConfig();
  const writes = { discovery: [] as Write[], area: [] as Write[], audit: [] as Write[], cache: [] as unknown[], logs: [] as unknown[], suggestions: [] as unknown[] };
  const locality = parseNominatimLocality(response)!;
  let leaseToken = "";
  let locationReads = 0;
  const snapshot = { id: "discovery", fid: 1, areaId: options.previousArea ? "old-area" : null,
    areaAssignmentSource: options.manualArea ? "MANUAL" : options.previousArea ? "OSM" : null, areaAssignmentStatus: "DETECTING", locationRevision: 1, deletedAt: null };
  const client = {
    $transaction: async (callback: (transaction: unknown) => Promise<unknown>) => callback(client),
    $executeRaw: async () => 1,
    $queryRaw: async () => [{ id: "discovery", ...coordinates,
      ...(options.staleDuringRequest && ++locationReads > 1 ? { latitude: 28.22 } : {}) }],
    areaBackfillRun: { findFirst: async () => null },
    discoveryAreaDetectionJob: {
      findFirst: async () => ({ id: "job", status: "QUEUED" }),
      updateMany: async ({ data }: Write) => { if (typeof data.leaseToken === "string") leaseToken = data.leaseToken; return { count: 1 }; },
      update: async () => ({}),
      findUnique: async () => ({ id: "job", discoveryId: "discovery", coordinateHash: coordinateFingerprint(coordinates),
        locationRevision: 1, leaseToken, status: "PROCESSING", forceRefresh: false, backfillRunId: null, attemptCount: 0 }),
    },
    discovery: {
      findUnique: async () => snapshot,
      findFirst: async () => snapshot,
      update: async (args: Write) => { writes.discovery.push(args); return snapshot; },
    },
    nominatimGeocodeCache: {
      findUnique: async ({ where }: { where: { providerKey_coordinateHash: { providerKey: string } } }) => {
        if (options.oldNegativeCache) return where.providerKey_coordinateHash.providerKey === config.providerKey
          ? { noResult: true, result: null, expiresAt: new Date(Date.now() + 60_000) } : null;
        return { noResult: false, result: locality, expiresAt: new Date(Date.now() + 60_000) };
      },
      upsert: async (args: unknown) => { writes.cache.push(args); },
    },
    nominatimRequestGate: {
      upsert: async () => ({ lastRequestedAt: null, suspendedUntil: null }),
      update: async () => ({}),
    },
    nominatimRequestLog: {
      findMany: async ({ where }: { where: { providerKey: string } }) => { assert.equal(where.providerKey, config.providerKey); return []; },
      create: async (args: unknown) => { writes.logs.push(args); },
      update: async () => ({}),
    },
    discoveryArea: {
      findFirst: async () => options.reuseArea ? { id: "area", name: locality.name, nameNe: locality.nameNe,
        nameSource: "OSM", areaType: locality.localityType, geographicContext: locality.geographicContext,
        osmContext: { ...locality.context, addressIdentityKey: localityIdentityKey(locality) }, isActive: true } : null,
      findUnique: async () => null,
      create: async (args: Write) => { writes.area.push(args); return { id: "area", ...args.data }; },
    },
    discoveryAreaSuggestion: { findFirst: async () => null, updateMany: async () => ({ count: 0 }),
      create: async (args: unknown) => { writes.suggestions.push(args); return { id: "suggestion" }; } },
    discoveryAreaAssignmentHistory: { create: async () => ({}) },
    auditLog: { create: async (args: Write) => { writes.audit.push(args); } },
    userNotification: { updateMany: async () => ({ count: 0 }) },
    user: { findMany: async () => [] },
  };
  return { client: client as unknown as PrismaClient, writes, config };
}

async function configured(run: () => Promise<void>) {
  const previous = { ...process.env };
  process.env.NOMINATIM_ENABLED = "true";
  process.env.NOMINATIM_USER_AGENT = "DiscoveryTests/1.0 (ops@example.com)";
  try { await run(); } finally { process.env = previous; }
}

test("a cached address component creates and assigns an Area without a manual suggestion or road OSM identity", () => configured(async () => {
  const { client, writes } = fixture({ previousArea: true });
  await processNextAreaDetectionJob(client, { fetcher: async () => { throw new Error("Cache must avoid the network"); } });
  assert.equal(writes.area.length, 1);
  assert.equal(writes.area[0].data.name, "Lakeside");
  assert.equal(writes.area[0].data.osmId, null);
  assert.equal(writes.area[0].data.osmType, null);
  assert.equal(writes.discovery[0].data.areaId, "area");
  assert.equal(writes.discovery[0].data.areaAssignmentStatus, "VERIFIED");
  assert.ok(writes.audit.some(({ data }) => data.action === "DISCOVERY_AREA_AUTO_ASSIGNED"));
}));

test("another coordinate in the same named place reuses the existing Area", () => configured(async () => {
  const { client, writes } = fixture({ reuseArea: true });
  await processNextAreaDetectionJob(client);
  assert.equal(writes.area.length, 0);
  assert.equal(writes.discovery[0].data.areaId, "area");
}));

test("an explicit manual override is preserved when the automatic result differs", () => configured(async () => {
  const { client, writes } = fixture({ previousArea: true, manualArea: true });
  await processNextAreaDetectionJob(client);
  assert.equal(writes.suggestions.length, 1);
  assert.ok(writes.discovery.every(({ data }) => data.areaId === undefined));
}));

test("old negative locality cache is retried once using the shared rate gate and the new cache namespace", () => configured(async () => {
  const { client, writes, config } = fixture({ oldNegativeCache: true });
  let requests = 0;
  await processNextAreaDetectionJob(client, { fetcher: async () => { requests++; return Response.json(response); } });
  assert.equal(requests, 1);
  assert.equal(writes.logs.length, 1);
  assert.equal(writes.discovery[0].data.areaId, "area");
  const saved = writes.cache[0] as { create: { providerKey: string }; where: { providerKey_coordinateHash: { providerKey: string } } };
  assert.equal(saved.create.providerKey, areaGeocodeCacheKey(config));
  assert.equal(saved.where.providerKey_coordinateHash.providerKey, areaGeocodeCacheKey(config));
}));

test("an address result for coordinates changed during processing does not assign an Area", () => configured(async () => {
  const { client, writes } = fixture({ staleDuringRequest: true });
  await processNextAreaDetectionJob(client);
  assert.equal(writes.area.length, 0);
  assert.equal(writes.discovery.length, 0);
}));
