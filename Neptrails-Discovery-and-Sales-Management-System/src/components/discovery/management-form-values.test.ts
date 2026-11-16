import assert from "node:assert/strict";
import test from "node:test";

import {
  getDiscoveryAreaChanges,
  getDiscoveryTypeChanges,
  type DiscoveryAreaFormValues,
  type DiscoveryTypeFormValues,
} from "./management-form-values";

test("a name-only Type edit does not resubmit its stable slug", () => {
  const initial: DiscoveryTypeFormValues = {
    name: "Hotel",
    slug: "hotel",
    description: null,
  };

  assert.deepEqual(
    getDiscoveryTypeChanges(initial, { ...initial, name: "Hotels" }),
    { name: "Hotels" },
  );
  assert.deepEqual(getDiscoveryTypeChanges(initial, initial), {});
});

test("an unrelated Area edit preserves an unavailable existing parent", () => {
  const initial = {
    name: "Thamel",
    slug: "thamel",
    areaType: "Tourism Area",
    description: null,
    parentId: "inactive-parent-id",
    location: null,
  };
  const values: DiscoveryAreaFormValues = {
    ...initial,
    description: "Central visitor area",
  };

  assert.deepEqual(getDiscoveryAreaChanges(initial, values), {
    description: "Central visitor area",
  });
  assert.deepEqual(
    getDiscoveryAreaChanges(initial, { ...values, parentId: null }),
    { description: "Central visitor area", parentId: null },
  );
});
