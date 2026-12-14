import type { EditorSideLayoutOptions, EditorSideColumnOptions } from "../../types";
import { getLayeredEditorSideTops } from "./layers";
import type { EditorSideLayoutItem } from "./types";

/** Minimum gap between colliding side items in CSS pixels. */
const EDITOR_SIDE_GAP = 8;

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
 * Places side items in visual anchor order without overlapping their columns.
 *
 * Left and right columns are independent except for full-width items. With
 * downward collision handling, items only displace one another in shared layers.
 * A full-width item follows its anchor (including visible descendants when reserving space)
 * and earlier items in its layers,
 * then prevents later items in those layers from crossing it. Uniform layouts
 * use one shared layer and retain their existing full-width barriers. Explicit
 * layers use downward collision handling even when the host defaults to uniform.
 *
 * @param items - Items sorted by visual alignment position and stable record order.
 * @param layout - Per-column alignment and collision policies.
 * @returns Top offsets keyed by stable item identity.
 */
export function getEditorSideTops(
  items: readonly EditorSideLayoutItem[],
  layout: EditorSideLayoutOptions = {},
): Map<string, number> {
  const uniform = layout.left?.overlap === "uniform" || layout.right?.overlap === "uniform";
  if (!uniform || items.some((item) => item.layers !== undefined)) {
    return getLayeredEditorSideTops(
      items,
      (item) => {
        if (item.placement === "full") {
          return item.bottom;
        }
        return getIdealTop(item, layout[item.placement]?.alignment === "top");
      },
      EDITOR_SIDE_GAP,
    );
  }
  const tops = new Map<string, number>();
  let segment: EditorSideLayoutItem[] = [];
  let barrierBottom: number | undefined;
  for (const item of items) {
    if (item.placement !== "full") {
      segment.push(item);
      continue;
    }
    barrierBottom = placeSegment(segment, layout.left, layout.right, barrierBottom, tops);
    const afterPrior = barrierBottom === undefined ? -Infinity : barrierBottom + EDITOR_SIDE_GAP;
    const top = Math.max(item.bottom, afterPrior);
    tops.set(item.id, top);
    barrierBottom = top + item.height;
    segment = [];
  }
  placeSegment(segment, layout.left, layout.right, barrierBottom, tops);
  return tops;
}

/**
 * Places the independent columns between two consecutive full-width barriers.
 *
 * @param items - Non-full items in stable visual order.
 * @param leftOptions - Optional policies for the left column.
 * @param rightOptions - Optional policies for the right column.
 * @param barrierBottom - Bottom of the preceding full-width item, if any.
 * @param tops - Result map updated with each placed item.
 * @returns Greatest occupied bottom, or the prior barrier when the segment is empty.
 */
function placeSegment(
  items: readonly EditorSideLayoutItem[],
  leftOptions: EditorSideColumnOptions | undefined,
  rightOptions: EditorSideColumnOptions | undefined,
  barrierBottom: number | undefined,
  tops: Map<string, number>,
): number | undefined {
  const minimumTop = barrierBottom === undefined ? undefined : barrierBottom + EDITOR_SIDE_GAP;
  const leftBottom = placeColumn(
    items.filter((item) => item.placement === "left"),
    leftOptions,
    minimumTop,
    tops,
  );
  const rightBottom = placeColumn(
    items.filter((item) => item.placement === "right"),
    rightOptions,
    minimumTop,
    tops,
  );
  const bottoms = [barrierBottom, leftBottom, rightBottom].filter(
    (bottom): bottom is number => bottom !== undefined,
  );
  return bottoms.length ? Math.max(...bottoms) : undefined;
}

/**
 * Places one column with its selected collision policy.
 *
 * @param items - Column items in stable visual order.
 * @param options - Optional alignment and collision policies.
 * @param minimumTop - Top boundary imposed by a preceding full-width item.
 * @param tops - Result map updated with placed offsets.
 * @returns Bottom of the last item, or undefined for an empty column.
 */
function placeColumn(
  items: readonly EditorSideLayoutItem[],
  options: EditorSideColumnOptions | undefined,
  minimumTop: number | undefined,
  tops: Map<string, number>,
): number | undefined {
  if (!items.length) {
    return undefined;
  }
  if (options?.overlap === "uniform") {
    return placeUniformColumn(items, options.alignment === "top", minimumTop, tops);
  }
  let bottom: number | undefined;
  for (const item of items) {
    const afterPrior = bottom === undefined ? -Infinity : bottom + EDITOR_SIDE_GAP;
    const top = Math.max(
      getIdealTop(item, options?.alignment === "top"),
      minimumTop ?? -Infinity,
      afterPrior,
    );
    tops.set(item.id, top);
    bottom = top + item.height;
  }
  return bottom;
}

/**
 * Places a column by pooling overlapping neighbors around their ideal tops.
 *
 * The transformed offsets form a monotonic sequence, so merging adjacent
 * conflicting groups visits and removes each group at most once.
 *
 * @param items - Column items in stable visual order.
 * @param alignToTop - Whether the column defaults to the anchor top instead of its center.
 * @param minimumTop - Top boundary imposed by a preceding full-width item.
 * @param tops - Result map updated with placed offsets.
 * @returns Bottom of the final item.
 */
function placeUniformColumn(
  items: readonly EditorSideLayoutItem[],
  alignToTop: boolean,
  minimumTop: number | undefined,
  tops: Map<string, number>,
): number {
  const prefixes: number[] = [];
  const groups: UniformGroup[] = [];
  let prefix = 0;
  for (let index = 0; index < items.length; index += 1) {
    prefixes.push(prefix);
    const idealOffset = getIdealTop(items[index]!, alignToTop) - prefix;
    groups.push(createUniformGroup(index, index + 1, idealOffset, minimumTop));
    while (groups.length > 1 && groups.at(-2)!.offset > groups.at(-1)!.offset) {
      const current = groups.pop()!;
      const previous = groups.pop()!;
      groups.push(
        createUniformGroup(
          previous.start,
          current.end,
          previous.idealOffsetTotal + current.idealOffsetTotal,
          minimumTop,
        ),
      );
    }
    prefix += items[index]!.height + EDITOR_SIDE_GAP;
  }
  for (const group of groups) {
    for (let index = group.start; index < group.end; index += 1) {
      tops.set(items[index]!.id, prefixes[index]! + group.offset);
    }
  }
  const last = items.length - 1;
  return tops.get(items[last]!.id)! + items[last]!.height;
}

/**
 * Creates one pooled group and applies a preceding barrier to its first group.
 *
 * @param start - First included item index.
 * @param end - Index after the last included item.
 * @param idealOffsetTotal - Sum of transformed ideal offsets in the group.
 * @param minimumTop - Boundary applying when the group contains the first item.
 * @returns Group with its centered, boundary-constrained shared offset.
 */
function createUniformGroup(
  start: number,
  end: number,
  idealOffsetTotal: number,
  minimumTop: number | undefined,
): UniformGroup {
  let offset = idealOffsetTotal / (end - start);
  if (start === 0 && minimumTop !== undefined) {
    offset = Math.max(offset, minimumTop);
  }
  return { start, end, idealOffsetTotal, offset };
}

/**
 * Calculates an item's unconstrained top from its anchor row and alignment.
 *
 * @param item - Anchor bounds and outer item height.
 * @param alignToTop - Whether to use row-top alignment when the item has no override.
 * @returns Ideal top before collision resolution.
 */
function getIdealTop(item: EditorSideLayoutItem, alignToTop: boolean): number {
  if ((item.alignment ?? (alignToTop ? "top" : "center")) === "top") {
    return item.top;
  }
  return (item.top + item.bottom - item.height) / 2;
}
