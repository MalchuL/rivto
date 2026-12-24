/** Vertical group alignment and collision resolution within an independent column. */
import type { SideItemMeasurement, SideItemPosition } from "./types";
import type { SideItemStack } from "./internal-types";
import { resolveUniformStackCollisions } from "./utils";
import type { SideColumnLayout } from "../types";

/**
 * Calculates two top positions for every side item in one column. The first
 * follows the document block. The second includes any movement needed to
 * avoid items beside neighboring blocks.
 *
 * Items beside the same block form a stack in the order supplied by the
 * caller. With "after" alignment, each stack starts below the block's visible
 * children. When a parent and its last child end at the same height, place
 * the child's stack first so it stays closer to the child.
 *
 * Each column is independent. Two columns on the same side of the editor
 * can occupy the same space without pushing each other's items away.
 *
 * All coordinates use the same origin. Items with the same anchor.id
 * share the first item's row and subtree bounds. Input measurements stay unchanged.
 *
 * With top alignment and a 10px gap, input [B1, A1, A2] becomes two stacks.
 * A precedes B on the page. A1 and A2 keep their order and move together.
 *
 * ```text
 * Document       Ideal stacks (shown apart)      Final column ("down")
 * 100 ┌ Block A   ┌ A1 ─────┐                    100 ┌ A1 ─────┐
 * 120 │           └─────────┘                    120 └─────────┘
 * 130 ├ Block B   ┌ A2 ─────┐  ┌ B1 ─────┐       130 ┌ A2 ─────┐
 * 150 │           └─────────┘  │         │       150 └─────────┘
 * 160 └                        │         │       160 ┌ B1 ─────┐
 * 180                          └─────────┘           │         │
 *                                                210 └─────────┘
 * ```
 *
 * @param items - Mounted measurements in the column's stable list order with unique item IDs.
 * @param options - Shared spacing, alignment and collision policy for the column,
 * with the gap already resolved to CSS pixels by the caller.
 * @returns Ideal and final top offsets in CSS pixels keyed by stable item identity, or an empty map
 * for an empty column. Offsets can be negative when a stack extends above the origin.
 */
export function calculateSideItemPositions(
  items: readonly SideItemMeasurement[],
  { alignment, gap, overlap }: SideColumnLayout & { gap: number },
): Map<string, SideItemPosition> {
  const stacks = buildOrderedStacks(items, alignment, gap);
  // idealStackTops[i] is the desired top of the entire stack at stacks[i].
  // Uniform placement can move earlier stacks up, so resolve it before emitting any item tops.
  const idealStackTops = stacks.map((stack) => getIdealStackTop(stack, alignment));
  let stackTops = idealStackTops;
  if (overlap === "uniform") {
    stackTops = idealStackTops.slice();
    resolveUniformStackCollisions(stacks, stackTops, gap);
  }
  const positionsByItemId = new Map<string, SideItemPosition>();

  // The first stack can start above the container, so zero would clip its ideal position.
  let nextItemTop = -Infinity;
  for (const [index, stack] of stacks.entries()) {
    // After each stack, nextItemTop holds its bottom plus one gap. Only "down" uses
    // that as a lower bound. "allow" keeps the ideal top and "uniform" already
    // has a resolved top. All three keep the gap between items in this stack.
    nextItemTop = overlap === "down" ? Math.max(nextItemTop, stackTops[index]!) : stackTops[index]!;
    let idealTop = idealStackTops[index]!;
    for (const item of stack.items) {
      positionsByItemId.set(item.id, { idealTop, top: nextItemTop });
      idealTop += item.height + gap;
      nextItemTop += item.height + gap;
    }
  }
  return positionsByItemId;
}

/**
 * Builds one list of side items per document block and orders the lists by
 * the edge they align to. A plugin can add a note for the last paragraph
 * first without changing the order in which the paragraphs appear.
 *
 * @param items - Measured items in insertion order within each block.
 * @param alignment - Determines which row or subtree boundary orders the stacks.
 * @param gap - CSS pixels between consecutive items within one stack.
 * @returns One stack per anchor with its full height and ordered items.
 */
function buildOrderedStacks(
  items: readonly SideItemMeasurement[],
  alignment: SideColumnLayout["alignment"],
  gap: number,
): SideItemStack[] {
  // Align each block's items as one stack. Only the second and later items
  // add a gap, so the stack height excludes space before and after it.
  const stacksByBlockId = new Map<string, SideItemStack>();
  for (const item of items) {
    const stack = stacksByBlockId.get(item.anchor.id);
    if (stack) {
      stack.items.push(item);
      stack.height += gap + item.height;
    } else {
      stacksByBlockId.set(item.anchor.id, {
        anchor: item.anchor,
        items: [item],
        height: item.height,
      });
    }
  }

  // Insertion order matters inside a stack. Between stacks, follow the
  // document even when a plugin added items for the bottom block first.
  return [...stacksByBlockId.values()].sort(({ anchor: first }, { anchor: second }) => {
    if (alignment === "after") {
      // A parent and its last child can end at the same pixel. Put the lower
      // row first so the child's stack stays closest to that shared edge.
      return first.blockBottom - second.blockBottom || second.rowTop - first.rowTop;
    }
    return alignment === "before" ? first.blockTop - second.blockTop : first.rowTop - second.rowTop;
  });
}

/**
 * Calculates the stack's unconstrained position before resolving any collisions.
 *
 * @param stack - Anchor row and subtree bounds and the total stack height.
 * @param alignment - Row alignment or a boundary of the visible subtree.
 * @returns Ideal top relative to the positioning boundary in CSS pixels.
 */
function getIdealStackTop(
  { anchor, height }: SideItemStack,
  alignment: SideColumnLayout["alignment"],
): number {
  switch (alignment) {
    case "before":
      return anchor.blockTop - height;
    case "top":
      return anchor.rowTop;
    case "center":
      // Place the stack midpoint on the row midpoint, even if the stack is taller.
      return (anchor.rowTop + anchor.rowBottom - height) / 2;
    case "bottom":
      return anchor.rowBottom - height;
    case "after":
      return anchor.blockBottom;
  }
}
