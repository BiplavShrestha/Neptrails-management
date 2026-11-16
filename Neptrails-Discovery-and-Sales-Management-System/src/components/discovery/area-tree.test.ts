import assert from "node:assert/strict";
import test from "node:test";

import {
  collectDescendantIds,
  flattenAreaTree,
  getValidParentCandidates,
  type DiscoveryAreaTreeNode,
} from "./area-tree";

function area(
  id: string,
  children: DiscoveryAreaTreeNode[] = [],
  isActive = true,
): DiscoveryAreaTreeNode {
  return {
    id,
    name: id,
    slug: id,
    areaType: null,
    description: null,
    parentId: null,
    parent: null,
    location: null,
    isActive,
    createdAt: "2026-10-06T00:00:00.000Z",
    updatedAt: "2026-10-06T00:00:00.000Z",
    children,
  };
}

test("flattenAreaTree preserves hierarchy depth and stable input order", () => {
  const roots = [area("a", [area("a-1"), area("a-2")]), area("b")];

  assert.deepEqual(
    flattenAreaTree(roots).map(({ area: node, depth }) => [node.id, depth]),
    [["a", 0], ["a-1", 1], ["a-2", 1], ["b", 0]],
  );
});

test("parent candidates exclude the current Area, descendants, and inactive Areas", () => {
  const roots = [
    area("province", [
      area("district", [area("municipality")]),
      area("inactive", [], false),
    ]),
    area("other"),
  ];

  assert.deepEqual([...collectDescendantIds(roots, "province")], [
    "district",
    "municipality",
    "inactive",
  ]);
  assert.deepEqual(
    getValidParentCandidates(roots, "district").map(({ area: node }) => node.id),
    ["province", "other"],
  );
});

test("malformed repeated/cyclic object graphs terminate defensively", () => {
  const root = area("root");
  const child = area("child");
  root.children.push(child);
  child.children.push(root);

  assert.deepEqual(
    flattenAreaTree([root]).map(({ area: node }) => node.id),
    ["root", "child"],
  );
  assert.deepEqual([...collectDescendantIds([root], "root")], ["child"]);
});
