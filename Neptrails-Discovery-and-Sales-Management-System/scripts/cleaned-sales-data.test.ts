import assert from "node:assert/strict";
import test from "node:test";
import type { Discovery } from "@prisma/client";
import { CLEANED_HEADERS, parseCleanedSales, buildCleanedSalesPatch } from "./cleaned-sales-data";

const cell = (value: string) => `"${value.replaceAll('"', '""')}"`;
function csv(rows: Record<string, string>[]) {
  return "\uFEFF" + [CLEANED_HEADERS.join(","), ...rows.map(row => CLEANED_HEADERS.map(key => cell(row[key] ?? "")).join(","))].join("\r\n");
}
const fixture = (overrides: Partial<Discovery> = {}): Discovery => ({ id: "00000000-0000-4000-8000-000000000001", fid: 179, finalpointFid: "179", propertyName: "Old hotel", name: "Original detail", phone: "111", address: "Old address", details: "Original details", typeId: null, photos: ["Photos/original.jpg"], discoveryListingImages: null, informationImages: null, deletedAt: null, ...overrides } as Discovery);
const typeIds = new Map([["Lodge", "00000000-0000-4000-8000-000000000002"]]);

test("maps real CSV fields, multiline details and structured extras without inventing roles", () => {
  const row = parseCleanedSales(csv([{ finalpoint_fid: "179", "Property Name": 'River &amp; Hill "Lodge"', Type: "Guest House", Phone: "00123; 00456", Address: "Pokhara", Details: "Line one\nLine two", Amenities: "Wi-Fi", "Room Count": "0", "Room Types": "family", "Location coordinate": "28.1, 83.2" }]))[0]!;
  const patch = buildCleanedSalesPatch(row, fixture(), null, typeIds);
  assert.equal(patch.propertyName, 'River & Hill "Lodge"');
  assert.equal(patch.phone, "00123; 00456");
  assert.equal(patch.typeId, typeIds.get("Lodge"));
  assert.match(patch.details!, /Line one\nLine two\n\nAmenities: Wi-Fi/);
  assert.match(patch.details!, /Room Count: 0/);
  assert.deepEqual(patch.location, { latitude: 28.1, longitude: 83.2 });
  for (const key of ["fid", "finalpointFid", "name", "status", "ownerContactName", "ownerName", "ownerPhone", "phoneContacts", "areaId", "trailRouteIds"]) assert.ok(!(key in patch));
});
test("protected system FIDs and source FIDs can never generate a patch", () => {
  const row = parseCleanedSales(csv([{ finalpoint_fid: "179", "Property Name": "Changed" }]))[0]!;
  for (const id of [267, 4567]) {
    assert.deepEqual(buildCleanedSalesPatch(row, fixture({ fid: id }), null, typeIds), {});
    assert.deepEqual(buildCleanedSalesPatch(row, fixture({ finalpointFid: String(id) }), null, typeIds), {});
  }
});
test("blank fields and unmapped types preserve current data, contacts and location", () => {
  const row = parseCleanedSales(csv([{ finalpoint_fid: "179", Type: "unknown", "Location coordinate": "nan, nan" }]))[0]!;
  assert.equal(row.invalidCoordinate, true);
  assert.deepEqual(buildCleanedSalesPatch(row, fixture(), { latitude: 28, longitude: 83 }, typeIds), {});
});
test("sensitive details are withheld and do not clear existing Business Details", () => {
  const row = parseCleanedSales(csv([{ finalpoint_fid: "179", Details: "Payment account information", Amenities: "Wi-Fi" }]))[0]!;
  assert.equal(row.detailsWithheld, true);
  assert.deepEqual(buildCleanedSalesPatch(row, fixture(), null, typeIds), {});
});
test("latest image classes win while omitted historical images remain; repeat is a no-op", () => {
  const row = parseCleanedSales(csv([{ finalpoint_fid: "179", "Sign Boards": '["Photos/sign.jpg"]', "Information Images": '["Photos/original.jpg"]', Photos: '["Photos/new.jpg"]' }]))[0]!;
  const before = fixture({ photos: ["Photos/original.jpg", "Photos/old.jpg"] });
  const patch = buildCleanedSalesPatch(row, before, null, typeIds);
  assert.deepEqual(patch.photos, ["Photos/new.jpg", "Photos/old.jpg"]);
  assert.deepEqual(patch.discoveryListingImages, ["Photos/sign.jpg"]);
  assert.deepEqual(patch.informationImages, ["Photos/original.jpg"]);
  assert.deepEqual(buildCleanedSalesPatch(row, { ...before, ...patch } as Discovery, null, typeIds), {});
});
test("duplicate identifiers, malformed rows and unsafe or duplicate images are rejected", () => {
  assert.throws(() => parseCleanedSales(csv([{ finalpoint_fid: "179" }, { finalpoint_fid: "179" }])), /duplicate source FID/);
  assert.throws(() => parseCleanedSales(csv([{ finalpoint_fid: "", "Property Name": "Missing identifier" }])), /source FID/);
  assert.throws(() => parseCleanedSales("fid,name\n179,Hotel"), /columns differ/);
  for (const Photos of ['["Photos/../private.jpg"]', '["https://example.com/photo.jpg"]', '["Photos/a.jpg","Photos/a.jpg"]', '{}', 'bad json']) assert.throws(() => parseCleanedSales(csv([{ finalpoint_fid: "179", Photos }])), /image/i);
  assert.throws(() => parseCleanedSales(csv([{ finalpoint_fid: "179", Photos: '["Photos/a.jpg"]', "Sign Boards": '["Photos/a.jpg"]' }])), /Conflicting image/);
});
test("deleted, mismatched, unsupported image shapes and invalid field lengths block import", () => {
  const row = parseCleanedSales(csv([{ finalpoint_fid: "179", "Property Name": "Updated" }]))[0]!;
  assert.throws(() => buildCleanedSalesPatch(row, fixture({ deletedAt: new Date() }), null, typeIds), /deleted/);
  assert.throws(() => buildCleanedSalesPatch(row, fixture({ finalpointFid: "180" }), null, typeIds), /Unmatched/);
  assert.throws(() => buildCleanedSalesPatch(row, fixture({ photos: { unexpected: "shape" } }), null, typeIds), /Unsupported/);
  assert.throws(() => buildCleanedSalesPatch({ ...row, phone: "1".repeat(101) }, fixture(), null, typeIds));
});
