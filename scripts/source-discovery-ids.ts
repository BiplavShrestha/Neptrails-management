import type { Discovery } from "@prisma/client";

import { parseBoundedCsv } from "../src/server/custom-data/csv";
import { PROTECTED_FIDS } from "./cleaned-sales-data";

export const SOURCE_DISCOVERY_ID_HEADERS = [
  "finalpoint_fid",
  "Property Name",
  "Discovery ID",
  "Type",
  "Phone",
  "Address",
  "Details",
  "Location coordinate",
  "Amenities",
  "Room Types",
  "Room Count",
  "Rates",
  "Sign Boards",
  "Information Images",
  "Photos",
  "Date",
  "Time",
  "Source",
] as const;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type SourceDiscoveryIdRow = {
  sourceRow: number;
  finalpointFid: string;
  sourceDiscoveryId: string;
};

export type SourceDiscoveryIdRecord = Pick<
  Discovery,
  "id" | "fid" | "finalpointFid" | "sourceDiscoveryId" | "deletedAt"
>;

export type SourceDiscoveryIdUpdate = {
  id: string;
  fid: number;
  finalpointFid: string;
  sourceRow: number;
  sourceDiscoveryId: string;
};

export function parseSourceDiscoveryIds(text: string): SourceDiscoveryIdRow[] {
  const { headers, rows } = parseBoundedCsv(text);
  if (JSON.stringify(headers) !== JSON.stringify(SOURCE_DISCOVERY_ID_HEADERS)) {
    throw new Error("CSV columns differ from the reviewed Discovery ID format.");
  }

  const sourceFidColumn = headers.indexOf("finalpoint_fid");
  const discoveryIdColumn = headers.indexOf("Discovery ID");
  const seenFids = new Set<string>();

  return rows.map((cells, index) => {
    const finalpointFid = cells[sourceFidColumn]!.trim();
    const sourceDiscoveryId = cells[discoveryIdColumn]!.trim().toLowerCase();
    if (!/^\d+$/.test(finalpointFid) || seenFids.has(finalpointFid)) {
      throw new Error(`Missing or duplicate source FID at CSV row ${index + 2}.`);
    }
    if (!UUID_PATTERN.test(sourceDiscoveryId)) {
      throw new Error(`Discovery ID must be a UUID at CSV row ${index + 2}.`);
    }
    seenFids.add(finalpointFid);
    return { sourceRow: index + 2, finalpointFid, sourceDiscoveryId };
  });
}

export function planSourceDiscoveryIdImport(
  rows: SourceDiscoveryIdRow[],
  records: SourceDiscoveryIdRecord[],
) {
  const recordsBySourceFid = new Map<string, SourceDiscoveryIdRecord[]>();
  for (const record of records) {
    if (!record.finalpointFid) continue;
    const matches = recordsBySourceFid.get(record.finalpointFid) ?? [];
    matches.push(record);
    recordsBySourceFid.set(record.finalpointFid, matches);
  }

  const protectedFids: number[] = [];
  const unchangedFids: number[] = [];
  const updates: SourceDiscoveryIdUpdate[] = [];
  for (const row of rows) {
    const matches = recordsBySourceFid.get(row.finalpointFid) ?? [];
    if (matches.length !== 1) {
      throw new Error(
        `Source FID ${row.finalpointFid} is missing or ambiguous; no fuzzy matching is allowed.`,
      );
    }
    const record = matches[0]!;
    if (record.deletedAt) {
      throw new Error(`Source FID ${row.finalpointFid} belongs to a deleted Discovery.`);
    }
    if (PROTECTED_FIDS.some((fid) => record.fid === fid || row.finalpointFid === String(fid))) {
      protectedFids.push(record.fid);
      continue;
    }
    if (record.sourceDiscoveryId && record.sourceDiscoveryId !== row.sourceDiscoveryId) {
      throw new Error(
        `Discovery ID conflicts with an existing value for source FID ${row.finalpointFid}.`,
      );
    }
    if (record.sourceDiscoveryId === row.sourceDiscoveryId) {
      unchangedFids.push(record.fid);
      continue;
    }
    updates.push({
      id: record.id,
      fid: record.fid,
      finalpointFid: row.finalpointFid,
      sourceRow: row.sourceRow,
      sourceDiscoveryId: row.sourceDiscoveryId,
    });
  }

  const idCounts = new Map<string, number>();
  for (const row of rows) {
    idCounts.set(row.sourceDiscoveryId, (idCounts.get(row.sourceDiscoveryId) ?? 0) + 1);
  }
  return {
    matched: rows.length,
    protectedFids: protectedFids.sort((left, right) => left - right),
    unchangedFids: unchangedFids.sort((left, right) => left - right),
    updates,
    uniqueSourceDiscoveryIds: idCounts.size,
    repeatedSourceDiscoveryIds: [...idCounts.values()].filter((count) => count > 1).length,
  };
}
