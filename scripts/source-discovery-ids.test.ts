import assert from "node:assert/strict";
import test from "node:test";

import {
  planSourceDiscoveryIdImport,
  SOURCE_DISCOVERY_ID_HEADERS,
  parseSourceDiscoveryIds,
  type SourceDiscoveryIdRecord,
} from "./source-discovery-ids";

const ID_A = "31e11a17-7141-4625-8e69-58ad3056ad67";
const ID_B = "6bb50297-395e-4d55-b818-9890a67e2c69";

function csv(rows: Array<{ fid: string; id: string }>) {
  const lines = rows.map(({ fid, id }) => {
    const cells = SOURCE_DISCOVERY_ID_HEADERS.map((header) => {
      if (header === "finalpoint_fid") return fid;
      if (header === "Discovery ID") return id;
      return "";
    });
    return cells.join(",");
  });
  return `\uFEFF${SOURCE_DISCOVERY_ID_HEADERS.join(",")}\n${lines.join("\n")}\n`;
}

function record(overrides: Partial<SourceDiscoveryIdRecord> = {}): SourceDiscoveryIdRecord {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    fid: 3271,
    finalpointFid: "3271",
    sourceDiscoveryId: null,
    deletedAt: null,
    ...overrides,
  };
}

test("Discovery ID CSV parser preserves repeated external IDs while requiring unique source FIDs", () => {
  const rows = parseSourceDiscoveryIds(csv([
    { fid: "179", id: ID_A },
    { fid: "2138", id: ID_A },
  ]));
  assert.deepEqual(rows, [
    { sourceRow: 2, finalpointFid: "179", sourceDiscoveryId: ID_A },
    { sourceRow: 3, finalpointFid: "2138", sourceDiscoveryId: ID_A },
  ]);
  assert.throws(
    () => parseSourceDiscoveryIds(csv([{ fid: "179", id: "not-a-uuid" }])),
    /must be a UUID/,
  );
  assert.throws(
    () => parseSourceDiscoveryIds(csv([{ fid: "179", id: ID_A }, { fid: "179", id: ID_B }])),
    /duplicate source FID/,
  );
});

test("Discovery ID planning matches exact source FIDs, keeps duplicates non-unique, and preserves protected records", () => {
  const rows = parseSourceDiscoveryIds(csv([
    { fid: "179", id: ID_A },
    { fid: "2138", id: ID_A },
    { fid: "267", id: ID_B },
  ]));
  const plan = planSourceDiscoveryIdImport(rows, [
    record({ id: "00000000-0000-4000-8000-000000000179", fid: 179, finalpointFid: "179" }),
    record({ id: "00000000-0000-4000-8000-000000002138", fid: 2138, finalpointFid: "2138" }),
    record({ id: "00000000-0000-4000-8000-000000000267", fid: 267, finalpointFid: "267" }),
  ]);
  assert.equal(plan.matched, 3);
  assert.equal(plan.uniqueSourceDiscoveryIds, 2);
  assert.equal(plan.repeatedSourceDiscoveryIds, 1);
  assert.deepEqual(plan.protectedFids, [267]);
  assert.deepEqual(plan.updates.map(({ fid }) => fid), [179, 2138]);
});

test("Discovery ID planning is idempotent and rejects ambiguous, deleted, or conflicting matches", () => {
  const rows = parseSourceDiscoveryIds(csv([{ fid: "3271", id: ID_B }]));
  const current = record({ sourceDiscoveryId: ID_B });
  assert.deepEqual(planSourceDiscoveryIdImport(rows, [current]).updates, []);
  assert.deepEqual(planSourceDiscoveryIdImport(rows, [current]).unchangedFids, [3271]);
  assert.throws(
    () => planSourceDiscoveryIdImport(rows, [current, record({ id: "00000000-0000-4000-8000-000000000002" })]),
    /missing or ambiguous/,
  );
  assert.throws(
    () => planSourceDiscoveryIdImport(rows, [record({ deletedAt: new Date() })]),
    /deleted Discovery/,
  );
  assert.throws(
    () => planSourceDiscoveryIdImport(rows, [record({ sourceDiscoveryId: ID_A })]),
    /conflicts with an existing value/,
  );
});
