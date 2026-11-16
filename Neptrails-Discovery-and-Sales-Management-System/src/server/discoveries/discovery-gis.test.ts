import assert from "node:assert/strict";
import test from "node:test";

import { Prisma } from "@prisma/client";

import { AuthError } from "@/server/auth/errors";

import {
  readDiscoveryLocations,
  validateDiscoveryLocation,
  writeDiscoveryLocation,
} from "./discovery-gis";

type SqlCall = { text: string; values: unknown[] };

class RecordingClient {
  executeCalls: SqlCall[] = [];
  queryCalls: SqlCall[] = [];
  rows: Array<{ id: string; latitude: number | string | null; longitude: number | string | null }> = [];
  readonly client: Prisma.TransactionClient;

  constructor() {
    this.client = {
      $executeRaw: async (query: TemplateStringsArray, ...values: unknown[]) => {
        this.executeCalls.push({ text: query.join("<parameter>"), values });
        return 1;
      },
      $queryRaw: async (query: Prisma.Sql) => {
        this.queryCalls.push({ text: query.strings.join("<parameter>"), values: [...query.values] });
        return structuredClone(this.rows);
      },
    } as unknown as Prisma.TransactionClient;
  }
}

test("Discovery coordinate validation uses the approved ranges", () => {
  assert.deepEqual(validateDiscoveryLocation({ latitude: -90, longitude: 180 }), { latitude: -90, longitude: 180 });
  assert.deepEqual(validateDiscoveryLocation({ latitude: 90, longitude: -180 }), { latitude: 90, longitude: -180 });
  for (const location of [
    { latitude: 91, longitude: 0 },
    { latitude: -91, longitude: 0 },
    { latitude: 0, longitude: 181 },
    { latitude: 0, longitude: -181 },
    { latitude: Number.NaN, longitude: 85 },
  ]) {
    assert.throws(
      () => validateDiscoveryLocation(location),
      (error: unknown) => error instanceof AuthError && error.code === "INVALID_COORDINATES",
    );
  }
});

test("Discovery point writes bind longitude before latitude", async () => {
  const database = new RecordingClient();
  const id = "00000000-0000-4000-8000-000000000009";
  await writeDiscoveryLocation(database.client, id, { latitude: 27.7172, longitude: 85.324 });
  const call = database.executeCalls[0]!;
  assert.match(call.text, /ST_MakePoint/);
  assert.match(call.text, /4326/);
  assert.deepEqual(call.values, [85.324, 27.7172, id]);
  assert.equal(call.text.includes("85.324"), false);
  assert.equal(call.text.includes(id), false);
});

test("Discovery point clearing uses SQL NULL and a bound id", async () => {
  const database = new RecordingClient();
  const id = "00000000-0000-4000-8000-000000000009";
  await writeDiscoveryLocation(database.client, id, null);
  assert.match(database.executeCalls[0]!.text, /"locationCoordinate" = NULL/);
  assert.deepEqual(database.executeCalls[0]!.values, [id]);
});

test("Discovery location reads map ST_Y to latitude and ST_X to longitude", async () => {
  const database = new RecordingClient();
  const id = "00000000-0000-4000-8000-000000000009";
  database.rows = [{ id, latitude: "27.7172", longitude: "85.324" }];
  const locations = await readDiscoveryLocations(database.client, [id]);
  assert.deepEqual(locations.get(id), { latitude: 27.7172, longitude: 85.324 });
  const call = database.queryCalls[0]!;
  assert.match(call.text, /ST_Y\("locationCoordinate"::geometry\)/);
  assert.match(call.text, /ST_X\("locationCoordinate"::geometry\)/);
  assert.deepEqual(call.values, [id]);
  assert.equal(call.text.includes(id), false);
});
