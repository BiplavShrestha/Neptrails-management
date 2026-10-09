import assert from "node:assert/strict";
import test from "node:test";

import { AuthError } from "@/server/auth/errors";

import { FIELD_TYPES, normalizeKey, validateCustomRecord, validateFieldConfiguration, type FieldDefinition } from "./validation";

const field = (overrides: Partial<FieldDefinition> = {}): FieldDefinition => ({ key: "vendor_name", label: "Vendor Name", fieldType: "TEXT", isRequired: true, isUnique: false, defaultValue: null, configuration: {}, deletedAt: null, ...overrides });

test("Custom Table and Field keys use a bounded stable identifier format", () => {
  assert.equal(normalizeKey("  Vendor_Name  "), "vendor_name");
  for (const value of ["1abc", "bad-name", "SELECT *", "a".repeat(65)]) assert.throws(() => normalizeKey(value), AuthError);
});

test("only the 12 approved initial Field types are accepted", () => {
  assert.equal(FIELD_TYPES.length, 12);
  for (const value of FIELD_TYPES) assert.deepEqual(validateFieldConfiguration(value, {}), {});
  assert.throws(() => validateFieldConfiguration("EXECUTABLE", {}), AuthError);
});

test("configuration validates bounded type-specific options and limits", () => {
  assert.deepEqual(validateFieldConfiguration("SELECT", { options: ["One", "Two"] }), { options: ["One", "Two"] });
  for (const value of [{ options: ["One", "One"] }, { options: [] }, { options: Array(101).fill("x") }, { nested: { value: true } }]) assert.throws(() => validateFieldConfiguration("SELECT", value), AuthError);
  assert.throws(() => validateFieldConfiguration("INTEGER", { min: 10, max: 2 }), AuthError);
  assert.throws(() => validateFieldConfiguration("TEXT", { minLength: 5, maxLength: 2 }), AuthError);
});

test("new records reject unknown/deleted keys and enforce required Fields", () => {
  assert.throws(() => validateCustomRecord([field()], { surprise: "x" }, "create"), AuthError);
  assert.throws(() => validateCustomRecord([field()], {}, "create"), AuthError);
  assert.throws(() => validateCustomRecord([field({ deletedAt: new Date() })], { vendor_name: "x" }, "create"), AuthError);
  assert.deepEqual(validateCustomRecord([field()], { vendor_name: "Lodge" }, "create"), { vendor_name: "Lodge" });
});

test("defaults, scalar types, select options, and multiselect values are validated", () => {
  const fields = [
    field({ key: "count", label: "Count", fieldType: "INTEGER", defaultValue: 3, isRequired: false }),
    field({ key: "active", label: "Active", fieldType: "BOOLEAN", defaultValue: false, isRequired: false }),
    field({ key: "region", label: "Region", fieldType: "SELECT", configuration: { options: ["East", "West"] }, isRequired: false }),
    field({ key: "tags", label: "Tags", fieldType: "MULTI_SELECT", configuration: { options: ["A", "B"] }, isRequired: false }),
  ];
  assert.deepEqual(validateCustomRecord(fields, { region: "East", tags: ["A", "B"] }, "create"), { count: 3, active: false, region: "East", tags: ["A", "B"] });
  assert.throws(() => validateCustomRecord(fields, { count: 1.2 }, "create"), AuthError);
  assert.throws(() => validateCustomRecord(fields, { region: "North" }, "create"), AuthError);
  assert.throws(() => validateCustomRecord(fields, { tags: ["A", "A"] }, "create"), AuthError);
});

test("date, datetime, email, phone, and URL are validated without executing input", () => {
  const types = [
    ["DATE", "2026-10-06", "2026-02-30"],
    ["DATETIME", "2026-10-06T10:00:00Z", "today"],
    ["EMAIL", "a@example.com", "bad"],
    ["PHONE", "+977 123456", "abc"],
    ["URL", "https://example.com", "javascript:alert(1)"],
  ] as const;
  for (const [fieldType, good, bad] of types) {
    const spec = field({ fieldType });
    assert.deepEqual(validateCustomRecord([spec], { vendor_name: good }, "create"), { vendor_name: good });
    assert.throws(() => validateCustomRecord([spec], { vendor_name: bad }, "create"), AuthError);
  }
});

test("unrelated edits preserve legacy deleted fields and historical removed options", () => {
  const fields = [field(), field({ key: "region", label: "Region", fieldType: "SELECT", configuration: { options: ["New"] }, isRequired: false }), field({ key: "legacy_code", deletedAt: new Date(), isRequired: false })];
  const original = { vendor_name: "Old", region: "Retired", legacy_code: "A12" };
  assert.deepEqual(validateCustomRecord(fields, { vendor_name: "New" }, "edit", original), { vendor_name: "New", region: "Retired", legacy_code: "A12" });
  assert.throws(() => validateCustomRecord(fields, { region: "Retired" }, "edit", original), AuthError);
});

test("legacy missing required fields do not block unrelated edits", () => {
  assert.deepEqual(validateCustomRecord([field(), field({ key: "notes", label: "Notes", isRequired: false })], { notes: "Updated" }, "edit", { notes: "Old" }), { notes: "Updated" });
  assert.throws(() => validateCustomRecord([field()], { vendor_name: null }, "edit", { vendor_name: "Old" }), AuthError);
});

test("record JSON is bounded and rejects nested arbitrary objects", () => {
  assert.throws(() => validateCustomRecord([field()], { vendor_name: "x".repeat(50_001) }, "create"), AuthError);
  assert.throws(() => validateCustomRecord([field()], { vendor_name: { executable: true } }, "create"), AuthError);
});
