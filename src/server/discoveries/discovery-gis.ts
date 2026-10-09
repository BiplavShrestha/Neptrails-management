import { Prisma } from "@prisma/client";

import { AuthError } from "@/server/auth/errors";

export type DiscoveryLocation = {
  latitude: number;
  longitude: number;
};

type LocationRow = {
  id: string;
  latitude: number | string | null;
  longitude: number | string | null;
};

type GisClient = Pick<
  Prisma.TransactionClient,
  "$executeRaw" | "$queryRaw"
>;

export function validateDiscoveryLocation(
  value: DiscoveryLocation,
): DiscoveryLocation {
  const { latitude, longitude } = value;
  if (
    typeof latitude !== "number" ||
    !Number.isFinite(latitude) ||
    latitude < -90 ||
    latitude > 90
  ) {
    throw invalidCoordinates("Latitude must be a number from -90 to 90.");
  }
  if (
    typeof longitude !== "number" ||
    !Number.isFinite(longitude) ||
    longitude < -180 ||
    longitude > 180
  ) {
    throw invalidCoordinates("Longitude must be a number from -180 to 180.");
  }

  return { latitude, longitude };
}

export async function writeDiscoveryLocation(
  client: GisClient,
  discoveryId: string,
  location: DiscoveryLocation | null,
): Promise<void> {
  if (location === null) {
    await client.$executeRaw`
      UPDATE "Discovery"
      SET "locationCoordinate" = NULL, "updatedAt" = CURRENT_TIMESTAMP
      WHERE "id" = ${discoveryId}::uuid
    `;
    return;
  }

  const normalized = validateDiscoveryLocation(location);
  // PostGIS uses X then Y, so longitude must precede latitude.
  await client.$executeRaw`
    UPDATE "Discovery"
    SET "locationCoordinate" = ST_SetSRID(
      ST_MakePoint(
        ${normalized.longitude}::double precision,
        ${normalized.latitude}::double precision
      ),
      4326
    )::geography,
    "updatedAt" = CURRENT_TIMESTAMP
    WHERE "id" = ${discoveryId}::uuid
  `;
}

export async function readDiscoveryLocations(
  client: GisClient,
  discoveryIds: readonly string[],
): Promise<Map<string, DiscoveryLocation | null>> {
  if (discoveryIds.length === 0) return new Map();

  const idParameters = Prisma.join(
    discoveryIds.map((discoveryId) => Prisma.sql`${discoveryId}`),
  );
  const rows = await client.$queryRaw<LocationRow[]>(Prisma.sql`
    SELECT
      "id"::text AS "id",
      CASE WHEN "locationCoordinate" IS NULL THEN NULL
        ELSE ST_Y("locationCoordinate"::geometry)
      END AS "latitude",
      CASE WHEN "locationCoordinate" IS NULL THEN NULL
        ELSE ST_X("locationCoordinate"::geometry)
      END AS "longitude"
    FROM "Discovery"
    WHERE "id"::text IN (${idParameters})
  `);

  const locations = new Map<string, DiscoveryLocation | null>();
  for (const row of rows) {
    const latitude = toFiniteNumber(row.latitude);
    const longitude = toFiniteNumber(row.longitude);
    locations.set(
      row.id,
      latitude === null || longitude === null
        ? null
        : { latitude, longitude },
    );
  }
  return locations;
}

function toFiniteNumber(value: number | string | null): number | null {
  if (value === null) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function invalidCoordinates(message: string): AuthError {
  return new AuthError("INVALID_COORDINATES", message, 400);
}
