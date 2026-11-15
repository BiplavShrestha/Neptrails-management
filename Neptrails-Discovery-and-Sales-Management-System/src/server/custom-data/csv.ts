import { createHash, createHmac, timingSafeEqual } from "node:crypto";

import { Prisma, type PrismaClient } from "@prisma/client";

import { assertPasswordChangeState, assertPermission } from "@/server/auth/current-user";
import { AuthError } from "@/server/auth/errors";
import { authUserSelect, toAuthUser } from "@/server/auth/permissions";
import type { AuthUser } from "@/server/auth/types";

import { audit, lockCustomScope } from "./custom-data";
import { parseCsvFieldValue, validateCustomRecord, type FieldDefinition } from "./validation";

export const CSV_LIMITS = { bytes: 2_000_000, rows: 1_000, columns: 50, cellCharacters: 10_000 } as const;
type Mapping = Record<string, string | null>;

function importError(message: string, code: "IMPORT_FILE_INVALID" | "IMPORT_MAPPING_INVALID" | "IMPORT_VALIDATION_FAILED" = "IMPORT_FILE_INVALID") {
  return new AuthError(code, message, 400);
}

function authorize(actor: AuthUser, permissions: string[]) {
  assertPasswordChangeState(actor);
  permissions.forEach((permission) => assertPermission(actor, permission));
}

const importPermissions = ["IMPORT_DATA", "CUSTOM_TABLE_VIEW", "CUSTOM_FIELD_VIEW", "CUSTOM_RECORD_CREATE"];
const exportPermissions = ["EXPORT_DATA", "CUSTOM_TABLE_VIEW", "CUSTOM_FIELD_VIEW", "CUSTOM_RECORD_VIEW"];

export function parseBoundedCsv(text: string) {
  if (Buffer.byteLength(text, "utf8") > CSV_LIMITS.bytes || text.includes("\0")) throw importError("CSV file is too large or contains invalid characters.");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let atCellStart = true;
  let closedQuote = false;
  const addCell = () => {
    if (cell.length > CSV_LIMITS.cellCharacters) throw importError("CSV cell exceeds the length limit.");
    row.push(cell);
    if (row.length > CSV_LIMITS.columns) throw importError("CSV has too many columns.");
    cell = "";
    atCellStart = true;
    closedQuote = false;
  };
  const addRow = () => {
    addCell();
    if (row.some((value) => value !== "")) rows.push(row);
    if (rows.length > CSV_LIMITS.rows + 1) throw importError("CSV has too many rows.");
    row = [];
  };
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]!;
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') { cell += '"'; index += 1; }
      else if (char === '"') { quoted = false; closedQuote = true; }
      else cell += char;
    } else if (char === '"') {
      if (!atCellStart) throw importError("Malformed CSV quoting.");
      quoted = true;
      atCellStart = false;
    } else if (char === ",") addCell();
    else if (char === "\r" || char === "\n") {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      addRow();
    } else {
      if (closedQuote) throw importError("Malformed CSV quoting.");
      cell += char;
      atCellStart = false;
    }
    if (cell.length > CSV_LIMITS.cellCharacters) throw importError("CSV cell exceeds the length limit.");
  }
  if (quoted) throw importError("CSV contains an unterminated quoted cell.");
  if (row.length || cell) addRow();
  if (rows.length < 1 || rows[0]!.length < 1) throw importError("CSV is empty.");
  const headers = rows.shift()!;
  headers[0] = headers[0]!.replace(/^\uFEFF/, "");
  if (headers.some((header) => !header.trim()) || new Set(headers).size !== headers.length) throw importError("CSV headers must be nonempty and distinct.");
  if (rows.some((value) => value.length !== headers.length)) throw importError("CSV rows do not match the header count.");
  return { headers, rows };
}

function validateMapping(headers: string[], fields: FieldDefinition[], mapping: Mapping) {
  if (Object.keys(mapping).some((header) => !headers.includes(header))) throw importError("Mapping contains an unknown CSV header.", "IMPORT_MAPPING_INVALID");
  const allowed = new Set(fields.map(({ key }) => key));
  const mapped = Object.values(mapping).filter((value): value is string => Boolean(value));
  if (mapped.length === 0 || mapped.some((key) => !allowed.has(key)) || new Set(mapped).size !== mapped.length) throw importError("CSV columns must map to distinct active Custom Fields.", "IMPORT_MAPPING_INVALID");
}

async function loadImportMetadata(client: PrismaClient | Prisma.TransactionClient, tableId: string) {
  const table = await client.customTable.findFirst({ where: { id: tableId, deletedAt: null, isActive: true }, select: { id: true } });
  if (!table) throw new AuthError("CUSTOM_TABLE_NOT_FOUND", "Custom Table was not found.", 404);
  const fields: FieldDefinition[] = await client.customField.findMany({ where: { tableId, deletedAt: null }, select: { key: true, label: true, fieldType: true, isRequired: true, isUnique: true, defaultValue: true, configuration: true, deletedAt: true } });
  return fields;
}

function inspectRows(headers: string[], rows: string[][], mapping: Mapping, fields: FieldDefinition[]) {
  const byKey = new Map(fields.map((field) => [field.key, field]));
  const errors: Array<{ row: number; message: string }> = [];
  const valid: Record<string, unknown>[] = [];
  const validRowNumbers: number[] = [];
  rows.forEach((cells, index) => {
    try {
      const submitted: Record<string, unknown> = {};
      headers.forEach((header, column) => {
        const key = mapping[header];
        if (key) submitted[key] = parseCsvFieldValue(byKey.get(key)!, cells[column]!);
      });
      valid.push(validateCustomRecord(fields, submitted, "create"));
      validRowNumbers.push(index + 2);
    }
    catch (error) { errors.push({ row: index + 2, message: error instanceof Error ? error.message : "Invalid row." }); }
  });
  return { valid, validRowNumbers, errors };
}

export async function previewCustomImport(client: PrismaClient, actor: AuthUser, tableId: string, csv: string, mapping: Mapping, sessionToken: string) {
  authorize(actor, importPermissions);
  const fields = await loadImportMetadata(client, tableId);
  const { headers, rows } = parseBoundedCsv(csv);
  validateMapping(headers, fields, mapping);
  const result = inspectRows(headers, rows, mapping, fields);
  for (const field of fields.filter(({ isUnique }) => isUnique)) {
    const seen = new Set<string>();
    for (const [index, record] of result.valid.entries()) {
      const value = record[field.key];
      if (value === null || value === undefined) continue;
      const token = JSON.stringify(value);
      if (seen.has(token)) result.errors.push({ row: result.validRowNumbers[index]!, message: `${field.label} repeats a unique value in the CSV.` });
      seen.add(token);
      const existing = await client.customRecord.findFirst({ where: { tableId, deletedAt: null, data: { path: [field.key], equals: value as Prisma.InputJsonValue } }, select: { id: true } });
      if (existing) result.errors.push({ row: result.validRowNumbers[index]!, message: `${field.label} already exists in this Custom Table.` });
    }
  }
  return { headers, mapping, totalRows: rows.length, validRows: rows.length - new Set(result.errors.map(({ row }) => row)).size, invalidRows: new Set(result.errors.map(({ row }) => row)).size, errors: result.errors.slice(0, 100), preview: result.valid.slice(0, 10), previewToken: makePreviewToken(actor.id, tableId, csv, mapping, sessionToken) };
}

export async function inspectCustomImportHeaders(client: PrismaClient, actor: AuthUser, tableId: string, csv: string) {
  authorize(actor, importPermissions);
  await loadImportMetadata(client, tableId);
  const parsed = parseBoundedCsv(csv);
  return { headers: parsed.headers, rowCount: parsed.rows.length };
}

export async function confirmCustomImport(client: PrismaClient, actor: AuthUser, tableId: string, csv: string, mapping: Mapping, sessionToken: string, previewToken: string) {
  authorize(actor, importPermissions);
  verifyPreviewToken(actor.id, tableId, csv, mapping, sessionToken, previewToken);
  const parsed = parseBoundedCsv(csv);
  if (parsed.rows.length === 0) throw importError("CSV has no data rows.");
  return client.$transaction(async (tx) => {
    await lockCustomScope(tx, `table:${tableId}`);
    const user = await tx.user.findUnique({ where: { id: actor.id }, select: authUserSelect });
    if (!user?.isActive) throw new AuthError("NOT_AUTHENTICATED", "Authentication is required.", 401);
    authorize(toAuthUser(user), importPermissions);
    const importTokenHash = createHash("sha256").update(previewToken).digest("hex");
    const previous = await tx.auditLog.findFirst({ where: { action: "CUSTOM_RECORDS_IMPORTED", entityType: "CustomTable", entityId: tableId, metadata: { path: ["importTokenHash"], equals: importTokenHash } }, select: { id: true } });
    if (previous) throw importError("This preview has already been imported.", "IMPORT_VALIDATION_FAILED");
    const fields = await loadImportMetadata(tx, tableId);
    validateMapping(parsed.headers, fields, mapping);
    const result = inspectRows(parsed.headers, parsed.rows, mapping, fields);
    if (result.errors.length) throw importError(`${result.errors.length} CSV rows failed validation; no records were created.`, "IMPORT_VALIDATION_FAILED");
    for (const field of fields.filter(({ isUnique }) => isUnique)) {
      const values = result.valid.map((row) => row[field.key]).filter((value) => value !== null && value !== undefined);
      if (new Set(values.map((value) => JSON.stringify(value))).size !== values.length) throw importError(`CSV contains duplicate values for unique field ${field.label}.`, "IMPORT_VALIDATION_FAILED");
      for (const value of values) {
        const existing = await tx.customRecord.findFirst({ where: { tableId, deletedAt: null, data: { path: [field.key], equals: value as Prisma.InputJsonValue } }, select: { id: true } });
        if (existing) throw importError(`Unique field ${field.label} already has a matching record.`, "IMPORT_VALIDATION_FAILED");
      }
    }
    await tx.customRecord.createMany({ data: result.valid.map((data) => ({ tableId, data: data as Prisma.InputJsonValue, createdById: actor.id })) });
    await audit(tx, actor, "CUSTOM_RECORDS_IMPORTED", "CustomTable", tableId, null, { rowCount: result.valid.length, fieldCount: new Set(Object.values(mapping).filter(Boolean)).size, importTokenHash });
    return { imported: result.valid.length };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 5_000, timeout: 30_000 });
}

function makePreviewToken(actorId: string, tableId: string, csv: string, mapping: Mapping, sessionToken: string) {
  const expiresAt = Date.now() + 15 * 60_000;
  return `${expiresAt}.${previewMac(actorId, tableId, csv, mapping, sessionToken, expiresAt)}`;
}

function verifyPreviewToken(actorId: string, tableId: string, csv: string, mapping: Mapping, sessionToken: string, token: string) {
  const match = /^(\d{13})\.([a-f0-9]{64})$/.exec(token);
  if (!match || Number(match[1]) <= Date.now() || Number(match[1]) > Date.now() + 15 * 60_000) throw importError("Import preview has expired or is invalid.", "IMPORT_VALIDATION_FAILED");
  const expected = previewMac(actorId, tableId, csv, mapping, sessionToken, Number(match[1]));
  if (!timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(match[2]!, "hex"))) throw importError("Import preview does not match the confirmed file and mapping.", "IMPORT_VALIDATION_FAILED");
}

function previewMac(actorId: string, tableId: string, csv: string, mapping: Mapping, sessionToken: string, expiresAt: number) {
  if (!sessionToken) throw importError("Import preview requires an authenticated session.", "IMPORT_VALIDATION_FAILED");
  const csvHash = createHash("sha256").update(csv).digest("hex");
  const mappingHash = createHash("sha256").update(JSON.stringify(Object.entries(mapping).sort(([left], [right]) => left.localeCompare(right)))).digest("hex");
  return createHmac("sha256", sessionToken).update(JSON.stringify([actorId, tableId, csvHash, mappingHash, expiresAt])).digest("hex");
}

export async function exportCustomCsv(client: PrismaClient, actor: AuthUser, tableId: string) {
  authorize(actor, exportPermissions);
  const table = await client.customTable.findFirst({ where: { id: tableId, deletedAt: null, isActive: true }, select: { id: true, slug: true } });
  if (!table) throw new AuthError("CUSTOM_TABLE_NOT_FOUND", "Custom Table was not found.", 404);
  const fields = await client.customField.findMany({ where: { tableId, deletedAt: null, isVisible: true }, select: { key: true }, orderBy: [{ sortOrder: "asc" }, { key: "asc" }] });
  return { filename: `${table.slug}.csv`, fields: fields.map(({ key }) => key) };
}

export async function* streamCustomCsv(client: PrismaClient, tableId: string, fieldKeys: string[]) {
  yield `${fieldKeys.map(csvCell).join(",")}\r\n`;
  let cursor: string | undefined;
  while (true) {
    const rows = await client.customRecord.findMany({ where: { tableId, deletedAt: null }, select: { id: true, data: true }, orderBy: { id: "asc" }, take: 200, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) });
    if (!rows.length) break;
    for (const row of rows) {
      const data = row.data && typeof row.data === "object" && !Array.isArray(row.data) ? row.data as Record<string, unknown> : {};
      yield `${fieldKeys.map((key) => csvCell(data[key])).join(",")}\r\n`;
    }
    cursor = rows.at(-1)!.id;
    if (rows.length < 200) break;
  }
}

export function csvCell(value: unknown) {
  const raw = value === null || value === undefined ? "" : Array.isArray(value) ? JSON.stringify(value) : String(value);
  // A leading apostrophe is displayed as literal text by spreadsheet applications.
  const safe = /^[\s\uFEFF\u200B]*[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replaceAll('"', '""')}"`;
}
