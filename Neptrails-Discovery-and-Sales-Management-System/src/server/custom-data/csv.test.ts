import assert from "node:assert/strict";
import test from "node:test";

import type { PrismaClient } from "@prisma/client";

import { AuthError } from "@/server/auth/errors";
import type { AuthUser } from "@/server/auth/types";

import { confirmCustomImport, csvCell, CSV_LIMITS, exportCustomCsv, parseBoundedCsv, previewCustomImport, streamCustomCsv } from "./csv";

const TABLE_ID = "00000000-0000-4000-8000-000000000701";
const actor = (permissions: string[]): AuthUser => ({ id: "actor", name: "Tester", email: "tester@example.com", phone: null, isActive: true, mustChangePassword: false, roles: [], permissions });
const field = { key: "vendor_name", label: "Vendor Name", fieldType: "TEXT", isRequired: true, isUnique: false, defaultValue: null, configuration: {}, deletedAt: null };
const permissions = ["IMPORT_DATA", "EXPORT_DATA", "CUSTOM_TABLE_VIEW", "CUSTOM_FIELD_VIEW", "CUSTOM_RECORD_CREATE", "CUSTOM_RECORD_VIEW"];
const SESSION_TOKEN = "isolated-test-session-token";

class FakeCsvDatabase {
  records: Array<{ tableId: string; data: Record<string, unknown> }> = [];
  audits: Array<Record<string, unknown>> = [];
  failAudit = false;
  readonly client: PrismaClient;

  constructor(private readonly fieldDefs = [field]) {
    const tx = {
      $executeRaw: async () => 1,
      user: { findUnique: async () => ({ id: "actor", name: "Tester", email: "tester@example.com", phone: null, isActive: true, mustChangePassword: false, userRoles: [{ role: { id: "role", name: "DATA_MANAGER", isActive: true, rolePermissions: permissions.map((key) => ({ permission: { key } })) } }] }) },
      customTable: { findFirst: async () => ({ id: TABLE_ID, slug: "vendors" }) },
      customField: { findMany: async ({ select }: { select: Record<string, boolean> }) => select.key && Object.keys(select).length === 1 ? this.fieldDefs.map(({ key }) => ({ key })) : this.fieldDefs },
      customRecord: {
        findFirst: async () => null,
        createMany: async ({ data }: { data: Array<{ tableId: string; data: Record<string, unknown> }> }) => { this.records.push(...data); return { count: data.length }; },
        findMany: async () => this.records.map((record, index) => ({ id: `record-${index}`, data: record.data })),
      },
      auditLog: { findFirst: async ({ where }: { where: { metadata: { equals: string } } }) => this.audits.find((audit) => (audit.metadata as { importTokenHash?: string }).importTokenHash === where.metadata.equals) ?? null, create: async ({ data }: { data: Record<string, unknown> }) => { if (this.failAudit) throw new Error("Audit failed"); this.audits.push(data); return { id: "audit" }; } },
    };
    this.client = {
      ...tx,
      $transaction: async <T>(callback: (client: typeof tx) => Promise<T>) => {
        const originalRecords = [...this.records];
        const originalAudits = [...this.audits];
        try { return await callback(tx); }
        catch (error) { this.records = originalRecords; this.audits = originalAudits; throw error; }
      },
    } as unknown as PrismaClient;
  }
}

test("bounded parser handles quoted commas, escaped quotes, Unicode, and embedded newlines", () => {
  assert.deepEqual(parseBoundedCsv('vendor_name,description\r\n"Cafe, Lodge","Line 1\nLine ""2"""\r\nनेपाली,ok\r\n'), {
    headers: ["vendor_name", "description"],
    rows: [["Cafe, Lodge", 'Line 1\nLine "2"'], ["नेपाली", "ok"]],
  });
});

test("CSV parser rejects malformed, empty, oversized, wide, long-cell, and excessive-row files", () => {
  for (const csv of ["", 'name\n"unterminated', 'name\n"ok"bad', "name,name\na,b", "name,age\na", `name\n${"x".repeat(CSV_LIMITS.cellCharacters + 1)}`, `${Array(CSV_LIMITS.columns + 1).fill("x").join(",")}`, `name\n${Array(CSV_LIMITS.rows + 1).fill("x").join("\n")}`, "x".repeat(CSV_LIMITS.bytes + 1)]) {
    assert.throws(() => parseBoundedCsv(csv), AuthError);
  }
});

test("import preview maps arbitrary headers, reports invalid rows, and never writes", async () => {
  const database = new FakeCsvDatabase();
  const result = await previewCustomImport(database.client, actor(permissions), TABLE_ID, "Business\nEverest Lodge\n\n", { Business: "vendor_name" }, SESSION_TOKEN);
  assert.equal(result.validRows, 1);
  assert.equal(result.invalidRows, 0);
  assert.equal(database.records.length, 0);
  assert.equal(database.audits.length, 0);
});

test("import rejects unmapped, duplicate-target, and invalid values", async () => {
  const database = new FakeCsvDatabase();
  await assert.rejects(previewCustomImport(database.client, actor(permissions), TABLE_ID, "Business\nLodge", { Business: "missing" }, SESSION_TOKEN), AuthError);
  await assert.rejects(previewCustomImport(database.client, actor(permissions), TABLE_ID, "A,B\nLodge,Other", { A: "vendor_name", B: "vendor_name" }, SESSION_TOKEN), AuthError);
  const result = await previewCustomImport(database.client, actor(permissions), TABLE_ID, "Business\nLodge\n", { Business: "vendor_name" }, SESSION_TOKEN);
  assert.equal(result.invalidRows, 0);
  assert.equal(database.records.length, 0);
});

test("invalid numeric CSV cells are reported by row without creating records", async () => {
  const database = new FakeCsvDatabase([{ ...field, key: "guest_count", label: "Guest Count", fieldType: "INTEGER" }]);
  const result = await previewCustomImport(database.client, actor(permissions), TABLE_ID, "Guests\nabc\n12", { Guests: "guest_count" }, SESSION_TOKEN);
  assert.equal(result.validRows, 1);
  assert.equal(result.invalidRows, 1);
  assert.equal(result.errors[0]?.row, 2);
  assert.equal(database.records.length, 0);
  await assert.rejects(confirmCustomImport(database.client, actor(permissions), TABLE_ID, "Guests\nabc\n12", { Guests: "guest_count" }, SESSION_TOKEN, result.previewToken), AuthError);
  assert.equal(database.records.length, 0);
});

test("import requires both IMPORT_DATA and Custom Record creation permission", async () => {
  const database = new FakeCsvDatabase();
  await assert.rejects(previewCustomImport(database.client, actor(["CUSTOM_RECORD_CREATE"]), TABLE_ID, "Business\nLodge", { Business: "vendor_name" }, SESSION_TOKEN), (error) => error instanceof AuthError && error.code === "NOT_AUTHORIZED");
  await assert.rejects(confirmCustomImport(database.client, actor(["IMPORT_DATA"]), TABLE_ID, "Business\nLodge", { Business: "vendor_name" }, SESSION_TOKEN, "invalid"), AuthError);
});

test("confirmation revalidates server-side, imports atomically, and audits only a summary", async () => {
  const database = new FakeCsvDatabase();
  const csv = "Business\nEverest\nAnnapurna";
  const mapping = { Business: "vendor_name" };
  const preview = await previewCustomImport(database.client, actor(permissions), TABLE_ID, csv, mapping, SESSION_TOKEN);
  await assert.rejects(confirmCustomImport(database.client, actor(permissions), TABLE_ID, csv, { Business: "unknown" }, SESSION_TOKEN, preview.previewToken), AuthError);
  assert.equal(database.records.length, 0);
  const result = await confirmCustomImport(database.client, actor(permissions), TABLE_ID, csv, mapping, SESSION_TOKEN, preview.previewToken);
  assert.deepEqual(result, { imported: 2 });
  assert.equal(database.records.length, 2);
  assert.equal(database.audits[0]?.action, "CUSTOM_RECORDS_IMPORTED");
  assert.equal(JSON.stringify(database.audits[0]).includes("Everest"), false);
  await assert.rejects(confirmCustomImport(database.client, actor(permissions), TABLE_ID, csv, mapping, SESSION_TOKEN, preview.previewToken), AuthError);
  database.failAudit = true;
  const rollbackCsv = "Business\nRolled Back";
  const rollbackPreview = await previewCustomImport(database.client, actor(permissions), TABLE_ID, rollbackCsv, mapping, SESSION_TOKEN);
  await assert.rejects(confirmCustomImport(database.client, actor(permissions), TABLE_ID, rollbackCsv, mapping, SESSION_TOKEN, rollbackPreview.previewToken));
  assert.equal(database.records.length, 2);
});

test("CSV export permission, active Field/Record filters, and deterministic headers", async () => {
  const database = new FakeCsvDatabase();
  await assert.rejects(exportCustomCsv(database.client, actor(["EXPORT_DATA"]), TABLE_ID), AuthError);
  const metadata = await exportCustomCsv(database.client, actor(permissions), TABLE_ID);
  assert.deepEqual(metadata, { filename: "vendors.csv", fields: ["vendor_name"] });
  database.records.push({ tableId: TABLE_ID, data: { vendor_name: "Cafe, Lodge", deleted_field: "secret" } });
  const text = (await Array.fromAsync(streamCustomCsv(database.client, TABLE_ID, metadata.fields))).join("");
  assert.match(text, /^"vendor_name"\r\n"Cafe, Lodge"\r\n$/);
  assert.equal(text.includes("deleted_field"), false);
});

test("export quotes cells and escapes spreadsheet formulas, including leading whitespace", () => {
  assert.equal(csvCell('A,"B"\nC'), '"A,""B""\nC"');
  for (const value of ["=SUM(1,2)", "+cmd", "-cmd", "@target", "  =1+1"]) assert.match(csvCell(value), /^"'/);
  assert.equal(csvCell("नेपाली"), '"नेपाली"');
});
