import { Prisma } from "@prisma/client";

import { AuthError } from "@/server/auth/errors";

export type AreaLocation = {
  latitude: number;
  longitude: number;
};

export type GeoJsonMultiPolygon = {
  type: "MultiPolygon";
  coordinates: unknown[];
};

export type AreaGisValue = {
  location: AreaLocation | null;
  hasBoundary: boolean;
  boundary?: GeoJsonMultiPolygon | null;
};

type GisReadRow = {
  id: string;
  latitude: number | string | null;
  longitude: number | string | null;
  hasBoundary: boolean;
  boundary?: unknown;
};

type GisClient = Pick<
  Prisma.TransactionClient,
  "$executeRaw" | "$queryRaw"
>;

export function validateAreaLocation(value: AreaLocation): AreaLocation {
  const { latitude, longitude } = value;

  if (
    typeof latitude !== "number" ||
    !Number.isFinite(latitude) ||
    latitude < -90 ||
    latitude > 90
  ) {
    throw new AuthError(
      "VALIDATION_ERROR",
      "Latitude must be a number from -90 to 90.",
      400,
    );
  }
  if (
    typeof longitude !== "number" ||
    !Number.isFinite(longitude) ||
    longitude < -180 ||
    longitude > 180
  ) {
    throw new AuthError(
      "VALIDATION_ERROR",
      "Longitude must be a number from -180 to 180.",
      400,
    );
  }

  return { latitude, longitude };
}

export async function writeAreaLocation(
  client: GisClient,
  areaId: string,
  location: AreaLocation | null,
): Promise<void> {
  if (location === null) {
    await client.$executeRaw`
      UPDATE "DiscoveryArea"
      SET "location" = NULL, "updatedAt" = CURRENT_TIMESTAMP
      WHERE "id" = ${areaId}::uuid
    `;
    return;
  }

  const normalized = validateAreaLocation(location);
  // ST_MakePoint takes X then Y: longitude must precede latitude.
  await client.$executeRaw`
    UPDATE "DiscoveryArea"
    SET "location" = ST_SetSRID(
      ST_MakePoint(
        ${normalized.longitude}::double precision,
        ${normalized.latitude}::double precision
      ),
      4326
    )::geography,
    "updatedAt" = CURRENT_TIMESTAMP
    WHERE "id" = ${areaId}::uuid
  `;
}

export async function readAreaGisValues(
  client: GisClient,
  areaIds: readonly string[],
  options: { includeBoundary?: boolean } = {},
): Promise<Map<string, AreaGisValue>> {
  if (areaIds.length === 0) return new Map();

  const idParameters = Prisma.join(
    areaIds.map((areaId) => Prisma.sql`${areaId}`),
  );
  const boundarySelection = options.includeBoundary
    ? Prisma.sql`, CASE
        WHEN "boundary" IS NULL THEN NULL
        ELSE ST_AsGeoJSON("boundary")::jsonb
      END AS "boundary"`
    : Prisma.empty;
  const rows = await client.$queryRaw<GisReadRow[]>(Prisma.sql`
    SELECT
      "id"::text AS "id",
      CASE WHEN "location" IS NULL THEN NULL
        ELSE ST_Y("location"::geometry)
      END AS "latitude",
      CASE WHEN "location" IS NULL THEN NULL
        ELSE ST_X("location"::geometry)
      END AS "longitude",
      ("boundary" IS NOT NULL) AS "hasBoundary"
      ${boundarySelection}
    FROM "DiscoveryArea"
    WHERE "id"::text IN (${idParameters})
  `);

  const values = new Map<string, AreaGisValue>();
  for (const row of rows) {
    const latitude = toFiniteNumber(row.latitude);
    const longitude = toFiniteNumber(row.longitude);
    const boundary = options.includeBoundary
      ? parseBoundary(row.boundary)
      : undefined;

    values.set(row.id, {
      location:
        latitude === null || longitude === null
          ? null
          : { latitude, longitude },
      hasBoundary: Boolean(row.hasBoundary),
      ...(options.includeBoundary ? { boundary } : {}),
    });
  }

  return values;
}

function toFiniteNumber(value: number | string | null): number | null {
  if (value === null) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function parseBoundary(value: unknown): GeoJsonMultiPolygon | null {
  if (
    value &&
    typeof value === "object" &&
    "type" in value &&
    value.type === "MultiPolygon" &&
    "coordinates" in value &&
    Array.isArray(value.coordinates)
  ) {
    return {
      type: "MultiPolygon",
      coordinates: value.coordinates,
    };
  }

  return null;
}
