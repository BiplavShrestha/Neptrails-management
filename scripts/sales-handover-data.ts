import path from "node:path";

export type SalesHandoverRecord = {
  sourceRow: number;
  sourceType: "FINALPOINT" | "IPHONE_NOTES";
  externalReference: string;
  finalpointFid: string | null;
  name: string;
  propertyName: string | null;
  rawType: string | null;
  typeName: string | null;
  phone: string | null;
  address: string | null;
  details: string | null;
  detailsWithheld: boolean;
  location: { latitude: number; longitude: number } | null;
  invalidCoordinate: boolean;
  photos: string[];
  discoveryListingImages: string[];
  informationImages: string[];
};

const HEADERS = [
  "finalpoint_fid",
  "Name",
  "Property Name",
  "Type",
  "Phone",
  "Address",
  "Details",
  "Location coordinate",
  "Photos",
  "Discovery Listing Images",
  "Information Images",
] as const;

const SENSITIVE_TEXT = /\b(?:password|passcode|login|log\s*in|credential|payment|bank|account|registration|citizenship|passport|licen[sc]e|otp|pin)\b|password|passcode/i;
const IMAGE_LINK = /\[[^\]]*\]\((Photos\/[^)]+)\)/g;

export function parseSalesHandover(
  source: string,
  photoExists: (relativePath: string) => boolean,
): SalesHandoverRecord[] {
  const tableLines = source.split(/\r?\n/).filter((line) => line.startsWith("|"));
  if (tableLines.length < 3) throw new Error("Sales handover table is missing.");
  const header = parseCells(tableLines[0]!, 0);
  if (header.some((value, index) => value !== HEADERS[index])) {
    throw new Error("Sales handover columns do not match the reviewed format.");
  }
  if (!parseCells(tableLines[1]!, 0).every((cell) => /^:?-{3,}:?$/.test(cell))) {
    throw new Error("Sales handover table separator is invalid.");
  }

  const seenFids = new Set<string>();
  return tableLines.slice(2).map((line, index) => {
    const sourceRow = index + 1;
    const cells = parseCells(line, sourceRow).map(decodeEntities);
    const [fidText, name, propertyNameText, rawTypeText, phoneText, addressText, detailsText, coordinateText, photosText, listingText, informationText] = cells;
    const finalpointFid = optional(fidText);
    if (finalpointFid) {
      if (seenFids.has(finalpointFid)) throw new Error(`Duplicate finalpoint FID at source row ${sourceRow}.`);
      seenFids.add(finalpointFid);
    }
    if (!name) throw new Error(`Name is missing at source row ${sourceRow}.`);
    const propertyName = optional(propertyNameText);
    const rawType = optional(rawTypeText);
    const phone = optional(phoneText);
    const address = optional(addressText);
    checkLength(finalpointFid, 500, "finalpoint FID", sourceRow);
    checkLength(name, 500, "Name", sourceRow);
    checkLength(propertyName, 500, "Property Name", sourceRow);
    checkLength(phone, 100, "Phone", sourceRow);
    checkLength(address, 2_000, "Address", sourceRow);
    checkLength(detailsText, 50_000, "Details", sourceRow);
    if ([name, propertyName, phone, address].some((value) => value && SENSITIVE_TEXT.test(value))) {
      throw new Error(`A normal Discovery field needs private-data review at source row ${sourceRow}.`);
    }

    const sourceType = finalpointFid ? "FINALPOINT" : "IPHONE_NOTES";
    const detailsWithheld = sourceType === "IPHONE_NOTES" || SENSITIVE_TEXT.test(detailsText);
    const coordinate = parseCoordinate(coordinateText);
    return {
      sourceRow,
      sourceType,
      externalReference: finalpointFid ?? `iphone_notes:${sourceRow}`,
      finalpointFid,
      name,
      propertyName,
      rawType,
      typeName: classifyType(rawType),
      phone,
      address,
      details: detailsWithheld ? null : optional(detailsText),
      detailsWithheld,
      location: coordinate.location,
      invalidCoordinate: coordinate.invalid,
      photos: parseImages(photosText, sourceRow, photoExists),
      discoveryListingImages: parseImages(listingText, sourceRow, photoExists),
      informationImages: parseImages(informationText, sourceRow, photoExists),
    };
  });
}

export function summarizeSalesHandover(records: readonly SalesHandoverRecord[]) {
  const typeCounts: Record<string, number> = {};
  for (const record of records) {
    const type = record.typeName ?? "Unassigned";
    typeCounts[type] = (typeCounts[type] ?? 0) + 1;
  }
  return {
    records: records.length,
    finalpoint: records.filter(({ sourceType }) => sourceType === "FINALPOINT").length,
    iphoneNotes: records.filter(({ sourceType }) => sourceType === "IPHONE_NOTES").length,
    withCoordinates: records.filter(({ location }) => location !== null).length,
    invalidCoordinateRows: records.filter(({ invalidCoordinate }) => invalidCoordinate).map(({ sourceRow }) => sourceRow),
    detailsWithheldRows: records.filter(({ detailsWithheld }) => detailsWithheld).map(({ sourceRow }) => sourceRow),
    typeCounts,
    withPropertyName: records.filter(({ propertyName }) => propertyName !== null).length,
    withPhone: records.filter(({ phone }) => phone !== null).length,
    withAddress: records.filter(({ address }) => address !== null).length,
    photos: records.reduce((count, record) => count + record.photos.length, 0),
    listingImages: records.reduce((count, record) => count + record.discoveryListingImages.length, 0),
    informationImages: records.reduce((count, record) => count + record.informationImages.length, 0),
  };
}

function parseCells(line: string, sourceRow: number): string[] {
  const cells = line.startsWith("|") && line.endsWith("|")
    ? line.slice(1, -1).split("|").map((cell) => cell.trim())
    : [];
  if (cells.length !== HEADERS.length) {
    throw new Error(`Sales handover column count is invalid at source row ${sourceRow}.`);
  }
  return cells;
}

export function decodeEntities(value: string): string {
  const named: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
  return value.replace(/&(?:#(x[0-9a-f]+|\d+)|(amp|lt|gt|quot|apos|nbsp));/gi, (match, numeric: string | undefined, name: string | undefined) => {
    if (name) return named[name.toLowerCase()] ?? match;
    const codePoint = numeric?.startsWith("x") ? Number.parseInt(numeric.slice(1), 16) : Number.parseInt(numeric ?? "", 10);
    try { return String.fromCodePoint(codePoint); } catch { return match; }
  });
}

function optional(value: string): string | null { return value.trim() || null; }

function checkLength(value: string | null, maximum: number, field: string, sourceRow: number) {
  if (value !== null && value.length > maximum) throw new Error(`${field} exceeds its limit at source row ${sourceRow}.`);
}

function parseCoordinate(value: string): { location: SalesHandoverRecord["location"]; invalid: boolean } {
  if (!value) return { location: null, invalid: false };
  const parts = value.split(",").map((part) => part.trim());
  if (parts.length !== 2 || parts.some((part) => part === "")) return { location: null, invalid: true };
  const latitude = Number(parts[0]);
  const longitude = Number(parts[1]);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
    return { location: null, invalid: true };
  }
  return { location: { latitude, longitude }, invalid: false };
}

function parseImages(value: string, sourceRow: number, photoExists: (relativePath: string) => boolean): string[] {
  if (!value) return [];
  const paths = [...value.matchAll(IMAGE_LINK)].map((match) => match[1]!);
  if (!paths.length || value.replace(IMAGE_LINK, "").trim()) throw new Error(`Image links are malformed at source row ${sourceRow}.`);
  if (paths.length > 100 || JSON.stringify(paths).length > 100_000) throw new Error(`Image list exceeds its limit at source row ${sourceRow}.`);
  for (const relativePath of paths) {
    if (!relativePath.startsWith("Photos/") || path.posix.normalize(relativePath) !== relativePath || relativePath.split("/").includes("..")) {
      throw new Error(`Image path is unsafe at source row ${sourceRow}.`);
    }
    if (!photoExists(relativePath)) throw new Error(`An image file is missing at source row ${sourceRow}.`);
  }
  return paths;
}

export function classifyType(rawType: string | null): string | null {
  const type = rawType?.toLowerCase() ?? "";
  if (type.includes("homestay")) return "Homestay";
  if (type.includes("resort")) return "Resort";
  if (type.includes("hotel")) return "Hotel";
  if (["guest house", "guesthouse", "lodge", "cottage"].some((part) => type.includes(part))) return "Lodge";
  if (["restaurant", "lunch", "lunc", "khaja", "cafe", "tea shop", "kitchen"].some((part) => type.includes(part))) return "Restaurant";
  if (type.includes("campground")) return "Campground";
  if (type.includes("campsite")) return "Campsite";
  if (type.includes("tour operator")) return "Tour Operator";
  if (type.trim() === "shop") return "Other";
  return null;
}
