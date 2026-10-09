import assert from "node:assert/strict";
import test from "node:test";

import { Prisma } from "@prisma/client";

import { AuthError } from "@/server/auth/errors";

import {
  readAreaGisValues,
  validateAreaLocation,
  writeAreaLocation,
} from "./area-gis";

type SqlCall = {
  text: string;
  values: unknown[];
};

type QueryRow = {
  id: string;
  latitude: number | string | null;
  longitude: number | string | null;
  hasBoundary: boolean;
  boundary?: unknown;
};

class RecordingGisClient {
  executeCalls: SqlCall[] = [];
  queryCalls: SqlCall[] = [];
  rows: QueryRow[] = [];

  readonly client: Prisma.TransactionClient;

  constructor() {
    this.client = {
      $executeRaw: async (
        query: TemplateStringsArray,
        ...values: unknown[]
      ): Promise<number> => {
        this.executeCalls.push({
          text: query.join("<parameter>"),
          values: [...values],
        });
        return 1;
      },
      $queryRaw: async (query: Prisma.Sql): Promise<unknown> => {
        this.queryCalls.push({
          text: query.strings.join("<parameter>"),
          values: [...query.values],
        });
        return structuredClone(this.rows);
      },
    } as unknown as Prisma.TransactionClient;
  }
}

function expectAuthError(
  callback: () => unknown,
  code: AuthError["code"],
): void {
  assert.throws(
    callback,
    (error: unknown) => error instanceof AuthError && error.code === code,
  );
}

test("location validation accepts boundary coordinates and rejects invalid ranges", () => {
  assert.deepEqual(
    validateAreaLocation({ latitude: -90, longitude: 180 }),
    { latitude: -90, longitude: 180 },
  );
  assert.deepEqual(
    validateAreaLocation({ latitude: 90, longitude: -180 }),
    { latitude: 90, longitude: -180 },
  );

  for (const latitude of [-90.000_1, 90.000_1, Number.NaN, Infinity]) {
    expectAuthError(
      () => validateAreaLocation({ latitude, longitude: 85.324 }),
      "VALIDATION_ERROR",
    );
  }
  for (const longitude of [-180.000_1, 180.000_1, Number.NaN, -Infinity]) {
    expectAuthError(
      () => validateAreaLocation({ latitude: 27.7172, longitude }),
      "VALIDATION_ERROR",
    );
  }
});

test("location writes bind longitude before latitude without interpolating values", async () => {
  const database = new RecordingGisClient();
  const areaId = "f4160f7f-0f0e-4905-9ec8-b1d224c2dc8b";

  await writeAreaLocation(database.client, areaId, {
    latitude: 27.7172,
    longitude: 85.324,
  });

  assert.equal(database.executeCalls.length, 1);
  const call = database.executeCalls[0];
  assert.match(call.text, /ST_MakePoint/);
  assert.match(call.text, /4326/);
  assert.match(call.text, /::geography/);
  assert.deepEqual(call.values, [85.324, 27.7172, areaId]);
  assert.equal(call.text.includes("85.324"), false);
  assert.equal(call.text.includes("27.7172"), false);
  assert.equal(call.text.includes(areaId), false);
});

test("clearing a location uses a bound Area id and writes SQL NULL", async () => {
  const database = new RecordingGisClient();
  const areaId = "28343c04-bc63-40b7-9350-e94bd44af7ab";

  await writeAreaLocation(database.client, areaId, null);

  assert.equal(database.executeCalls.length, 1);
  assert.match(database.executeCalls[0].text, /"location" = NULL/);
  assert.deepEqual(database.executeCalls[0].values, [areaId]);
  assert.equal(database.executeCalls[0].text.includes(areaId), false);
});

test("location reads convert PostGIS X/Y values into longitude/latitude", async () => {
  const database = new RecordingGisClient();
  const areaId = "8c593523-bb7a-42bd-8d5a-276d3711bdf7";
  database.rows = [
    {
      id: areaId,
      latitude: "27.7172",
      longitude: "85.3240",
      hasBoundary: false,
    },
  ];

  const result = await readAreaGisValues(database.client, [areaId]);

  assert.deepEqual(result.get(areaId), {
    location: { latitude: 27.7172, longitude: 85.324 },
    hasBoundary: false,
  });
  const call = database.queryCalls[0];
  assert.match(call.text, /ST_Y\("location"::geometry\)/);
  assert.match(call.text, /AS "latitude"/);
  assert.match(call.text, /ST_X\("location"::geometry\)/);
  assert.match(call.text, /AS "longitude"/);
  assert.deepEqual(call.values, [areaId]);
  assert.equal(call.text.includes(areaId), false);
});

test("GIS reads parameterize every Area id and safely parse MultiPolygon boundaries", async () => {
  const database = new RecordingGisClient();
  const firstId = "7d15b09e-bad9-4dce-accc-d7a952b1dab3";
  const secondId = "835ff115-e530-4a37-b99f-6cf18d0efae3";
  const boundary = {
    type: "MultiPolygon" as const,
    coordinates: [[[[85.3, 27.7], [85.4, 27.7], [85.3, 27.7]]]],
  };
  database.rows = [
    {
      id: firstId,
      latitude: null,
      longitude: null,
      hasBoundary: true,
      boundary,
    },
    {
      id: secondId,
      latitude: 28,
      longitude: 84,
      hasBoundary: true,
      boundary: { type: "Polygon", coordinates: [] },
    },
  ];

  const result = await readAreaGisValues(
    database.client,
    [firstId, secondId],
    { includeBoundary: true },
  );

  assert.deepEqual(result.get(firstId), {
    location: null,
    hasBoundary: true,
    boundary,
  });
  assert.deepEqual(result.get(secondId), {
    location: { latitude: 28, longitude: 84 },
    hasBoundary: true,
    boundary: null,
  });
  const call = database.queryCalls[0];
  assert.match(call.text, /ST_AsGeoJSON/);
  assert.deepEqual(call.values, [firstId, secondId]);
  assert.equal(call.text.includes(firstId), false);
  assert.equal(call.text.includes(secondId), false);
});

test("empty GIS reads avoid issuing a raw database query", async () => {
  const database = new RecordingGisClient();
  const result = await readAreaGisValues(database.client, []);

  assert.equal(result.size, 0);
  assert.equal(database.queryCalls.length, 0);
});
