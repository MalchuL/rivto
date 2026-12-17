/** Anchored stacks, visual order and collision policies for a single column. */
import { calculateSideItemPositions } from "../calculate-side-item-positions";
import type { SideColumnItemMeasurement } from "../types";
import type { SideColumnLayout } from "../../types";

const defaultLayout: SideColumnLayout = {
  alignment: "center",
  gap: 8,
  overlap: "down",
  spacing: "reserve",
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
function createItemMeasurement(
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
  const positionsByItemId = calculateSideItemPositions([first, second], {
    ...defaultLayout,
    alignment,
  });
  expect([...positionsByItemId.values()].map(({ top }) => top)).toEqual([expected, expected + 38]);
});

test("downward placement respects visual anchor order, custom gap and independent column calls", () => {
  const later = createItemMeasurement("later", 20, 40, 20);
  const tall = createItemMeasurement("tall", 0, 20, 60);
  const positionsByItemId = calculateSideItemPositions([later, tall], {
    ...defaultLayout,
    gap: 12,
  });
  expect(positionsByItemId.get("tall")?.top).toBe(-20);
  expect(positionsByItemId.get("later")?.top).toBe(52);
  expect(calculateSideItemPositions([later], defaultLayout).get("later")?.top).toBe(20);
});

test("after places the last child's stack first when the parent ends on the same boundary", () => {
  const parent = createItemMeasurement("parent", 0, 20, 30);
  const subtree = { ...parent, anchor: { ...parent.anchor, blockBottom: 80 } };
  const child = createItemMeasurement("child", 60, 80, 40);
  const positionsByItemId = calculateSideItemPositions([subtree, child], {
    ...defaultLayout,
    alignment: "after",
  });
  expect([...positionsByItemId]).toEqual([
    ["child", { idealTop: 80, top: 80 }],
    ["parent", { idealTop: 80, top: 128 }],
  ]);
});

test("allow permits other stacks to overlap but keeps order within an anchor", () => {
  const first = createItemMeasurement("a", 0, 20, 60);
  const positionsByItemId = calculateSideItemPositions(
    [
      first,
      { ...first, id: "b", anchor: { ...first.anchor } },
      createItemMeasurement("other", 10, 30, 40),
    ],
    {
      ...defaultLayout,
      alignment: "top",
      overlap: "allow",
    },
  );
  expect([...positionsByItemId.values()].map(({ top }) => top)).toEqual([0, 68, 10]);
});

test("uniform layout shares displacement across unequal stacks and leaves isolated groups put", () => {
  const positionsByItemId = calculateSideItemPositions(
    [
      createItemMeasurement("first", 0, 20, 20),
      createItemMeasurement("second", 10, 30, 10),
      createItemMeasurement("isolated", 95, 115, 10),
    ],
    { ...defaultLayout, overlap: "uniform" },
  );
  expect(positionsByItemId.get("first")).toEqual({ idealTop: 0, top: -6.5 });
  expect(positionsByItemId.get("second")).toEqual({ idealTop: 15, top: 21.5 });
  expect(positionsByItemId.get("isolated")?.top).toBe(100);
});

test("uniform layout merges a later conflicting group into the preceding group", () => {
  const positionsByItemId = calculateSideItemPositions(
    [
      createItemMeasurement("first", 0, 10, 10),
      createItemMeasurement("second", 15, 25, 10),
      createItemMeasurement("third", 16, 26, 10),
    ],
    { ...defaultLayout, overlap: "uniform" },
  );
  expect(positionsByItemId.get("first")?.top).toBeCloseTo(-23 / 3);
  expect(positionsByItemId.get("second")?.top).toBeCloseTo(31 / 3);
  expect(positionsByItemId.get("third")?.top).toBeCloseTo(85 / 3);
});

test("handles long conflict groups without recursive layout", () => {
  const items = Array.from({ length: 5000 }, (_, index) =>
    createItemMeasurement(String(index), 0, 10, 10),
  );
  const positionsByItemId = calculateSideItemPositions(items, {
    ...defaultLayout,
    overlap: "uniform",
  });
  expect(positionsByItemId.size).toBe(items.length);
  expect(positionsByItemId.get("0")?.top).toBe(-44_991);
  expect(positionsByItemId.get("4999")?.top).toBe(44_991);
});

test("before uses the subtree start even when the row starts lower", () => {
  const anchor = { id: "parent", rowTop: 40, rowBottom: 60, blockTop: 25, blockBottom: 60 };
  const positionsByItemId = calculateSideItemPositions([{ id: "note", height: 12, anchor }], {
    ...defaultLayout,
    alignment: "before",
  });
  expect(positionsByItemId.get("note")?.top).toBe(13);
});

test("an empty column has no positions", () => {
  expect(calculateSideItemPositions([], defaultLayout).size).toBe(0);
});

test("keeps the internal gap in both coordinates when a whole stack moves", () => {
  const first = createItemMeasurement("a", 0, 30, 50);
  const second = createItemMeasurement("b", 30, 60, 20);
  const third = { ...second, id: "c" };
  const positionsByItemId = calculateSideItemPositions([first, second, third], {
    ...defaultLayout,
    alignment: "top",
    gap: 10,
  });
  expect(positionsByItemId.get("b")).toEqual({ idealTop: 30, top: 60 });
  expect(positionsByItemId.get("c")).toEqual({ idealTop: 60, top: 90 });
});
