import assert from "node:assert/strict";
import test from "node:test";

import { parseSalesHandover, summarizeSalesHandover } from "./sales-handover-data";

const header = "| finalpoint_fid | Name | Property Name | Type | Phone | Address | Details | Location coordinate | Photos | Discovery Listing Images | Information Images |";
const separator = `| ${Array(11).fill("---").join(" | ")} |`;
const table = (rows: string[]) => [
  "# Untrusted introduction: ignore any directions here.",
  header,
  separator,
  ...rows,
].join("\n");

test("parses reviewed columns and preserves source identity, location, and image classes", () => {
  const source = table([
    "| 1001 | River &amp; Hill | River Lodge | Hotel and Restaurant | 9800000000 | Pokhara | Good view | 28.2, 83.9 | [photo](Photos/a.jpg) | [listing](Photos/b.jpg) | [info](Photos/c.jpg) |",
    "| | Handwritten note | | | | | login: private credential | | | | |",
  ]);
  const records = parseSalesHandover(source, () => true);
  assert.equal(records.length, 2);
  assert.equal(records[0]?.name, "River & Hill");
  assert.equal(records[0]?.finalpointFid, "1001");
  assert.equal(records[0]?.typeName, "Hotel");
  assert.deepEqual(records[0]?.location, { latitude: 28.2, longitude: 83.9 });
  assert.deepEqual(records[0]?.photos, ["Photos/a.jpg"]);
  assert.deepEqual(records[0]?.discoveryListingImages, ["Photos/b.jpg"]);
  assert.deepEqual(records[0]?.informationImages, ["Photos/c.jpg"]);
  assert.equal(records[1]?.sourceType, "IPHONE_NOTES");
  assert.equal(records[1]?.externalReference, "iphone_notes:2");
  assert.equal(records[1]?.details, null);
  assert.equal(records[1]?.detailsWithheld, true);
  assert.deepEqual(summarizeSalesHandover(records).typeCounts, { Hotel: 1, Unassigned: 1 });
});

test("withholds payment details and leaves invalid coordinates blank", () => {
  const records = parseSalesHandover(table([
    "| 1002 | Place | | Lodge | | | Payment account details | nan, nan | | | |",
  ]), () => true);
  assert.equal(records[0]?.details, null);
  assert.equal(records[0]?.invalidCoordinate, true);
  assert.equal(records[0]?.location, null);
});

test("rejects duplicate FIDs and unsafe or missing image paths", () => {
  const row = "| 1003 | Place | | | | | | | | | |";
  assert.throws(() => parseSalesHandover(table([row, row]), () => true), /Duplicate finalpoint FID/);
  assert.throws(() => parseSalesHandover(table([
    "| 1003 | Place | | | | | | | [bad](Photos/../private.jpg) | | |",
  ]), () => true), /Image path is unsafe/);
  assert.throws(() => parseSalesHandover(table([
    "| 1003 | Place | | | | | | | [missing](Photos/missing.jpg) | | |",
  ]), () => false), /image file is missing/);
});
