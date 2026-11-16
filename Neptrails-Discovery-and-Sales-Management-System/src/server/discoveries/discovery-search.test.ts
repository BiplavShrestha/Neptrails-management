import assert from "node:assert/strict";
import test from "node:test";
import { discoverySearchWhere } from "./discovery-search";
import { discoveryListQuerySchema } from "@/app/api/discoveries/request";

test("numeric searches match only the exact system FID, never phone substrings", () => {
  assert.deepEqual(discoverySearchWhere(" 1135 "), { fid: 1135 });
  assert.deepEqual(discoverySearchWhere("001135", "fid"), { fid: 1135 });
  assert.deepEqual(discoverySearchWhere("1135", "phone"), { OR: [
    { phone: { contains: "1135", mode: "insensitive" } },
    ...["ownerPrimary", "ownerSecondary", "hotelPrimary", "hotelSecondary", "primary", "secondary", "third", "fourth"].map((key) => ({ phoneContacts: { path: [key, "number"], string_contains: "1135" } })),
  ] });
  assert.deepEqual(discoverySearchWhere("1135", "sourceFid"), { finalpointFid: { equals: "1135", mode: "insensitive" } });
});

test("text search remains available; invalid search modes and FIDs are rejected", () => {
  assert.ok(discoverySearchWhere("Lodge").OR);
  assert.ok(discoverySearchWhere("1135", "text").OR);
  assert.deepEqual(discoverySearchWhere(""), {});
  for (const value of ["12x", "-1", "1.5", "0", "2147483648", "1 OR 1=1"]) {
    assert.throws(() => discoverySearchWhere(value, "fid"), /valid FID/);
  }
  assert.throws(() => discoverySearchWhere("x", "sql" as never), /Invalid search mode/);
  assert.equal(discoveryListQuerySchema.safeParse({ searchMode: "sql" }).success, false);
  assert.equal(discoveryListQuerySchema.safeParse({ onboardingLikelihood: "6" }).success, false);
});
