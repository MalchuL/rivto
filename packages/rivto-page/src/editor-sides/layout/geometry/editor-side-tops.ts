/** Vertical group alignment and collision resolution within an independent column. */
import type { SideColumnLayout } from "../types";
import type { EditorSideLayoutItem } from "./types";

/** Components sharing one anchor form a single ordered stack. */
type AnchorGroup = {
  /** Anchor geometry shared by all components in the list. */
  readonly anchor: EditorSideLayoutItem;
  /** Items in explicit list order, including when overlap is allowed. */
  readonly items: EditorSideLayoutItem[];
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
 * @param items - Mounted measurements in the column's stable list order.
 * @param options - Shared spacing, alignment and collision policy for the column.
 * @returns Top offsets keyed by stable item identity.
 */
export function getEditorSideTops(
  items: readonly EditorSideLayoutItem[],
  { alignment, gap, overlap }: SideColumnLayout,
): Map<string, number> {
  const anchors = new Map<string, AnchorGroup>();
  for (const item of items) {
    const group = anchors.get(item.blockAnchorId);
    if (group) {
      group.items.push(item);
      group.height += gap + item.height;
    } else {
      anchors.set(item.blockAnchorId, { anchor: item, items: [item], height: item.height });
    }
  }
  const groups = [...anchors.values()].sort(({ anchor: first }, { anchor: second }) => {
    if (alignment === "after") {
      return first.blockBottom - second.blockBottom || second.top - first.top;
    }
    return alignment === "before" ? first.blockTop - second.blockTop : first.top - second.top;
  });
  const offsets = groups.map((group) => getIdealTop(group, alignment));
  if (overlap === "uniform") {
    placeUniformColumn(groups, offsets, gap);
  }
  const tops = new Map<string, number>();
  let next = -Infinity;
  for (const [index, group] of groups.entries()) {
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
      return anchor.top;
    case "center":
      return (anchor.top + anchor.bottom - height) / 2;
    case "bottom":
      return anchor.bottom - height;
    case "after":
      return anchor.blockBottom;
  }
}

/**
 * Places a column by pooling overlapping neighbors around their ideal tops.
 *
 * The transformed offsets form a monotonic sequence, so merging adjacent
 * conflicting groups visits and removes each group at most once.
 *
 * @param items - Stacks in stable visual order with gaps included in each stack.
 * @param offsets - Ideal stack positions replaced in place by their resolved tops.
 * @param gap - Minimum separation between consecutive stacks in CSS pixels.
 * @returns All stacks use their shared displacement within each conflict group.
 */
function placeUniformColumn(items: readonly AnchorGroup[], offsets: number[], gap: number): void {
  const prefixes: number[] = [];
  const groups: UniformGroup[] = [];
  let prefix = 0;
  for (const [index, item] of items.entries()) {
    prefixes.push(prefix);
    const idealOffset = offsets[index]! - prefix;
    groups.push(createUniformGroup(index, index + 1, idealOffset));
    while (groups.length > 1 && groups.at(-2)!.offset > groups.at(-1)!.offset) {
      const current = groups.pop()!;
      const previous = groups.pop()!;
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
