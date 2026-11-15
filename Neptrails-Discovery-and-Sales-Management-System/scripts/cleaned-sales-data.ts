import type { Discovery } from "@prisma/client";
import { parseBoundedCsv } from "../src/server/custom-data/csv";
import { updateDiscoveryRequestSchema } from "../src/app/api/discoveries/request";
import { IMAGE_COLLECTIONS, localImageReference } from "../src/lib/discovery-fields";
import { validateDiscoveryLocation, type DiscoveryLocation } from "../src/server/discoveries/discovery-gis";
import { classifyType, decodeEntities } from "./sales-handover-data";

export const PROTECTED_FIDS = [267, 4567] as const;
export const CLEANED_HEADERS = ["finalpoint_fid", "Property Name", "Type", "Phone", "Address", "Details", "Location coordinate", "Amenities", "Room Types", "Room Count", "Rates", "Sign Boards", "Information Images", "Photos", "Date", "Time", "Source"] as const;
const sensitive = /\b(?:password|passcode|login|log\s*in|credential|payment|bank|account|registration|citizenship|passport|licen[sc]e|otp|pin)\b/i;
export type CleanedSalesRow = ReturnType<typeof parseCleanedSales>[number];
export type CleanedSalesPatch = { propertyName?: string; phone?: string; address?: string; details?: string; typeId?: string; location?: DiscoveryLocation; photos?: string[]; discoveryListingImages?: string[]; informationImages?: string[] };

export function parseCleanedSales(text: string) {
  const { headers, rows } = parseBoundedCsv(text);
  if (JSON.stringify(headers) !== JSON.stringify(CLEANED_HEADERS)) throw new Error("CSV columns differ from the reviewed format.");
  const seen = new Set<string>();
  return rows.map((cells, index) => {
    const row = Object.fromEntries(headers.map((key, column) => [key, decodeEntities(cells[column]!).trim()])) as Record<typeof CLEANED_HEADERS[number], string>;
    const fid = row.finalpoint_fid;
    if (!/^\d+$/.test(fid) || seen.has(fid)) throw new Error(`Missing or duplicate source FID at CSV row ${index + 2}.`);
    seen.add(fid);
    if ([row["Property Name"], row.Phone, row.Address, row.Type, row.Source].some(value => sensitive.test(value))) throw new Error(`Private-data review required at CSV row ${index + 2}.`);
    const detailsParts = [row.Details, ...["Amenities", "Room Types", "Room Count", "Rates"].flatMap(key => row[key as keyof typeof row] ? [`${key}: ${row[key as keyof typeof row]}`] : [])].filter(Boolean);
    const detailsWithheld = detailsParts.some(value => sensitive.test(value));
    let location: DiscoveryLocation | null = null;
    let invalidCoordinate = false;
    if (row["Location coordinate"]) {
      try {
        const parts = row["Location coordinate"].split(",").map(value => value.trim());
        if (parts.length !== 2 || parts.some(value => !value)) throw new Error("Invalid coordinates");
        location = validateDiscoveryLocation({ latitude: Number(parts[0]), longitude: Number(parts[1]) });
      } catch { invalidCoordinate = true; }
    }
    const imageLists = ["Photos", "Sign Boards", "Information Images"].map(key => {
      let value: unknown;
      try { value = row[key as keyof typeof row] ? JSON.parse(row[key as keyof typeof row]) : []; } catch { throw new Error(`Invalid image JSON at CSV row ${index + 2}.`); }
      if (!Array.isArray(value) || value.length > 100 || value.some(ref => typeof ref !== "string" || localImageReference(ref) !== ref) || new Set(value).size !== value.length) throw new Error(`Unsafe or duplicate image reference at CSV row ${index + 2}.`);
      return value as string[];
    });
    const allImages = imageLists.flat();
    if (new Set(allImages).size !== allImages.length) throw new Error(`Conflicting image categories at CSV row ${index + 2}.`);
    return { sourceRow: index + 2, finalpointFid: fid, propertyName: row["Property Name"], phone: row.Phone, address: row.Address,
      rawType: row.Type, typeName: classifyType(row.Type), details: detailsWithheld ? "" : detailsParts.join("\n\n"), detailsWithheld,
      location, invalidCoordinate, photos: imageLists[0]!, discoveryListingImages: imageLists[1]!, informationImages: imageLists[2]!,
      date: row.Date, time: row.Time, source: row.Source };
  });
}

export function isProtectedSalesRecord(current: Pick<Discovery, "fid" | "finalpointFid">) {
  return PROTECTED_FIDS.some(fid => current.fid === fid || current.finalpointFid === String(fid));
}

export function buildCleanedSalesPatch(row: CleanedSalesRow, current: Discovery, location: DiscoveryLocation | null, typeIds: Map<string, string>): CleanedSalesPatch {
  if (isProtectedSalesRecord(current)) return {};
  if (current.deletedAt || current.finalpointFid !== row.finalpointFid) throw new Error(`Unmatched or deleted record for source FID ${row.finalpointFid}.`);
  const patch: CleanedSalesPatch = {};
  for (const key of ["propertyName", "phone", "address", "details"] as const) {
    if (row[key] && row[key] !== current[key]) patch[key] = row[key];
  }
  if (row.typeName) {
    const typeId = typeIds.get(row.typeName);
    if (!typeId) throw new Error(`Mapped type is unavailable for source FID ${row.finalpointFid}.`);
    if (current.typeId !== typeId) patch.typeId = typeId;
  }
  if (row.location && JSON.stringify(row.location) !== JSON.stringify(location)) patch.location = row.location;
  // Latest categories take precedence for explicitly supplied photos. Preserve
  // historical references omitted from the CSV; never delete original files.
  const incoming = new Set(IMAGE_COLLECTIONS.flatMap(key => row[key]));
  for (const key of IMAGE_COLLECTIONS) {
    const existing = current[key];
    if (existing !== null && (!Array.isArray(existing) || existing.some(ref => typeof ref !== "string" || localImageReference(ref) !== ref))) throw new Error(`Unsupported existing images for FID ${current.fid}.`);
    const old = (existing ?? []) as string[];
    const merged = [...row[key], ...old.filter(ref => !incoming.has(ref))];
    if (JSON.stringify(old) !== JSON.stringify(merged)) patch[key] = merged;
  }
  if (Object.keys(patch).length) updateDiscoveryRequestSchema.parse(patch);
  return patch;
}
