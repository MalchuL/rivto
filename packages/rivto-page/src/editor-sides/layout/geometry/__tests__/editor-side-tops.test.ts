/** Anchored stacks, visual order and collision policies for a single column. */
import { getEditorSideTops } from "../editor-side-tops";
import type { SideColumnItemMeasurement, SideColumnLayout } from "../types";

const defaults: SideColumnLayout = {
  alignment: "center",
  gap: 8,
  overlap: "down",
};

/**
 * Supplies a mounted item with the row and shell sharing their edges by default.
 *
 * @param id - Stable item and anchor identity for a single-item stack.
 * @param rowTop - First pixel of the anchor row.
 * @param rowBottom - Last edge of its own row.
 * @param height - Outer height of the measured item.
 * @returns Anchor and item geometry, overridable for multi-item subtrees.
 */
function item(
  id: string,
  rowTop: number,
  rowBottom: number,
  height: number,
): SideColumnItemMeasurement {
  return {
    id,
    height,
    anchor: { id, rowTop, rowBottom, blockTop: rowTop, blockBottom: rowBottom },
  };
}

test.each([
  ["before", 52],
  ["top", 100],
  ["center", 86],
  ["bottom", 72],
  ["after", 200],
] as const)("aligns a complete ordered stack at %s in the column", (alignment, expected) => {
  const anchor = { id: "block", rowTop: 100, rowBottom: 120, blockTop: 100, blockBottom: 200 };
  const first = { id: "a", height: 30, anchor };
  const second = { ...first, id: "later", height: 10 };
  const tops = getEditorSideTops([first, second], { ...defaults, alignment });
  expect([...tops.values()]).toEqual([expected, expected + 38]);
});

test("downward placement respects visual anchor order, custom gap and independent column calls", () => {
  const later = item("later", 20, 40, 20);
  const tall = item("tall", 0, 20, 60);
  const tops = getEditorSideTops([later, tall], { ...defaults, gap: 12 });
  expect(tops.get("tall")).toBe(-20);
  expect(tops.get("later")).toBe(52);
  expect(getEditorSideTops([later], defaults).get("later")).toBe(20);
});

test("after places the last child's stack first when the parent ends on the same boundary", () => {
  const parent = item("parent", 0, 20, 30);
  const subtree = { ...parent, anchor: { ...parent.anchor, blockBottom: 80 } };
  const child = item("child", 60, 80, 40);
  const tops = getEditorSideTops([subtree, child], { ...defaults, alignment: "after" });
  expect([...tops]).toEqual([
    ["child", 80],
    ["parent", 128],
  ]);
});

test("allow permits other stacks to overlap but keeps order within an anchor", () => {
  const first = item("a", 0, 20, 60);
  const tops = getEditorSideTops(
    [first, { ...first, id: "b", anchor: { ...first.anchor } }, item("other", 10, 30, 40)],
    {
      ...defaults,
      alignment: "top",
      overlap: "allow",
    },
  );
  expect([...tops.values()]).toEqual([0, 68, 10]);
});

test("uniform layout shares displacement across unequal stacks and leaves isolated groups put", () => {
  const tops = getEditorSideTops(
    [item("first", 0, 20, 20), item("second", 10, 30, 10), item("isolated", 95, 115, 10)],
    { ...defaults, overlap: "uniform" },
  );
  expect(tops.get("first")).toBe(-6.5);
  expect(tops.get("second")).toBe(21.5);
  expect(tops.get("isolated")).toBe(100);
});

test("uniform layout merges a later conflicting group into the preceding group", () => {
  const tops = getEditorSideTops(
    [item("first", 0, 10, 10), item("second", 15, 25, 10), item("third", 16, 26, 10)],
    { ...defaults, overlap: "uniform" },
  );
  expect(tops.get("first")).toBeCloseTo(-23 / 3);
  expect(tops.get("second")).toBeCloseTo(31 / 3);
  expect(tops.get("third")).toBeCloseTo(85 / 3);
});

test("handles long conflict groups without recursive layout", () => {
  const items = Array.from({ length: 5000 }, (_, index) => item(String(index), 0, 10, 10));
  const tops = getEditorSideTops(items, { ...defaults, overlap: "uniform" });
  expect(tops.size).toBe(items.length);
  expect(tops.get("0")).toBe(-44_991);
  expect(tops.get("4999")).toBe(44_991);
});

test("before uses the subtree start even when the row starts lower", () => {
  const anchor = { id: "parent", rowTop: 40, rowBottom: 60, blockTop: 25, blockBottom: 60 };
  const tops = getEditorSideTops([{ id: "note", height: 12, anchor }], {
    ...defaults,
    alignment: "before",
  });
  expect(tops.get("note")).toBe(13);
});

test("an empty column has no positions", () => {
  expect(getEditorSideTops([], defaults).size).toBe(0);
});
