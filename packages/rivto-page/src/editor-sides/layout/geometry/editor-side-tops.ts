/** Vertical group alignment and collision resolution within an independent column. */
import type { BlockAnchorMeasurement, SideColumnItemMeasurement, SideColumnLayout } from "./types";

/** Components sharing one anchor form a single ordered stack. */
type AnchorGroup = {
  /** Anchor geometry shared by all components in the list. */
  readonly anchor: BlockAnchorMeasurement;
  /** Items in explicit list order, including when overlap is allowed. */
  readonly items: SideColumnItemMeasurement[];
  /** Height of all components plus the intervening gaps. */
  height: number;
};

/** Contiguous items sharing one offset in the uniform layout. */
type UniformGroup = {
  /** First item index included by the group. */
  readonly start: number;
  /** Index after the last item included by the group. */
  readonly end: number;
  /** Sum of transformed ideal tops used to center the group. */
  readonly idealOffsetTotal: number;
  /** Shared transformed top after collision resolution. */
  readonly offset: number;
};

/**
 * Places items in visual anchor order, resolving collisions within one column.
 *
 * The original per-block insertion order survives grouping. After-aligned groups
 * follow the complete visible subtree, so a last child's group precedes its
 * parent's when both end on the same boundary. Left, center and right columns
 * are independent and sharing a physical position does not join their queues.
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
 * @param options - Shared spacing, alignment and collision policy for the column.
 * @returns Top offsets in CSS pixels keyed by stable item identity, or an empty map
 * for an empty column. Offsets can be negative when a stack extends above the origin.
 */
export function getEditorSideTops(
  items: readonly SideColumnItemMeasurement[],
  { alignment, gap, overlap }: SideColumnLayout,
): Map<string, number> {
  // Align each block's items as one stack. Only the second and later items
  // add a gap, so the stack height excludes space before and after it.
  const anchors = new Map<string, AnchorGroup>();
  for (const item of items) {
    const group = anchors.get(item.anchor.id);
    if (group) {
      group.items.push(item);
      group.height += gap + item.height;
    } else {
      anchors.set(item.anchor.id, { anchor: item.anchor, items: [item], height: item.height });
    }
  }

  // Insertion order matters inside a stack. Between stacks, follow the
  // document even when a plugin added items for the bottom block first.
  const groups = [...anchors.values()].sort(({ anchor: first }, { anchor: second }) => {
    if (alignment === "after") {
      // A parent and its last child can end at the same pixel. Put the lower
      // row first so the child's stack stays closest to that shared edge.
      return first.blockBottom - second.blockBottom || second.rowTop - first.rowTop;
    }
    return alignment === "before" ? first.blockTop - second.blockTop : first.rowTop - second.rowTop;
  });

  // offsets[i] is the desired top of the entire stack at groups[i].
  // Uniform placement can move earlier stacks up, so resolve it before emitting any item tops.
  const offsets = groups.map((group) => getIdealTop(group, alignment));
  if (overlap === "uniform") {
    placeUniformColumn(groups, offsets, gap);
  }
  const tops = new Map<string, number>();

  // The first stack can start above the container, so zero would clip its ideal position.
  let next = -Infinity;
  for (const [index, group] of groups.entries()) {
    // After each stack, next holds its bottom plus one gap. Only "down" uses
    // that as a lower bound. "allow" keeps the ideal top and "uniform" already
    // has a resolved top. All three keep the gap between items in this stack.
    next = overlap === "down" ? Math.max(next, offsets[index]!) : offsets[index]!;
    for (const item of group.items) {
      tops.set(item.id, next);
      next += item.height + gap;
    }
  }
  return tops;
}

/**
 * Calculates the stack's unconstrained position before resolving any collisions.
 *
 * @param group - Anchor row and subtree bounds and the total stack height.
 * @param alignment - Row alignment or a boundary of the visible subtree.
 * @returns Ideal top relative to the positioning boundary in CSS pixels.
 */
function getIdealTop(
  { anchor, height }: AnchorGroup,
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

/**
 * Places a column by pooling overlapping neighbors around their ideal tops.
 *
 * Subtracting the height and gap of every preceding stack turns the minimum
 * spacing constraint into a simple ordering rule. Whenever two neighboring
 * offsets are out of order, use their mean weighted by the number of stacks.
 * Adding the preceding heights and gaps back restores the original coordinates.
 *
 * The resolved offsets form a monotonic sequence in this transformed space, so merging adjacent
 * conflicting groups visits and removes each group at most once.
 *
 * The same two 50px stacks need 60px between their tops with a 10px gap.
 * Subtracting that distance exposes the conflict. The mean is taken per
 * stack, so A's two items have the same combined weight as B's one item.
 *
 * ```text
 *                         A (A1, A2)       B (B1)
 * Ideal top                  100             130
 * Subtract prefix          100 − 0         130 − 60
 *                            100      >       70
 *                              └─────┬───────┘
 * Shared offset               (100 + 70) / 2 = 85
 * Add prefix                85 + 0          85 + 60
 * Final top                   85             145
 * Shift                    ↑ 15px          ↓ 15px
 * ```
 *
 * @param items - Stacks in stable visual order with gaps included in each stack.
 * @param offsets - Ideal stack positions replaced in place by their resolved tops.
 * @param gap - Minimum separation between consecutive stacks in CSS pixels.
 * @returns All stacks in a conflict group share a transformed offset, with individual tops restored in place.
 */
function placeUniformColumn(items: readonly AnchorGroup[], offsets: number[], gap: number): void {
  // Each item here is a whole anchor stack. A uniform group spans one or
  // more consecutive stacks that need to move together to keep their gaps.
  const prefixes: number[] = [];
  const groups: UniformGroup[] = [];
  let prefix = 0;
  for (const [index, item] of items.entries()) {
    // prefix is the space needed by all earlier stacks and their trailing gaps.
    // With 50px stacks and a 10px gap, the prefixes are 0, 60, 120, ...
    prefixes.push(prefix);
    const idealOffset = offsets[index]! - prefix;
    groups.push(createUniformGroup(index, index + 1, idealOffset));

    // After subtracting prefixes, equal offsets mean exactly one gap fits.
    // A smaller offset on the right means the two groups are too close.
    // Merging can pull the new group above its previous neighbor, so check again.
    while (groups.length > 1 && groups.at(-2)!.offset > groups.at(-1)!.offset) {
      const current = groups.pop()!;
      const previous = groups.pop()!;
      // Add totals so each stack gets one vote in the mean. Averaging the two
      // group means would give a single stack as much weight as a group of ten.
      groups.push(
        createUniformGroup(
          previous.start,
          current.end,
          previous.idealOffsetTotal + current.idealOffsetTotal,
        ),
      );
    }
    prefix += item.height + gap;
  }

  // Restore each stack's own prefix. Stacks in one group share an offset
  // but end up at different tops, separated by the previous height and gap.
  for (const group of groups) {
    for (let index = group.start; index < group.end; index += 1) {
      offsets[index] = prefixes[index]! + group.offset;
    }
  }
}

/**
 * Creates one pooled group whose stacks share their mean transformed offset.
 *
 * @param start - First included stack index.
 * @param end - Index after the last included stack.
 * @param idealOffsetTotal - Sum of transformed ideal offsets in the group.
 * @returns Group with its centered shared offset, ready for merging with neighbors.
 */
function createUniformGroup(start: number, end: number, idealOffsetTotal: number): UniformGroup {
  return { start, end, idealOffsetTotal, offset: idealOffsetTotal / (end - start) };
}
