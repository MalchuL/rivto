import type { SideBlockPlacement } from "./side-blocks-store";

const SIDE_BLOCK_GAP = 8;

/** Connector presentation shared by every non-full-width side item. */
export type SideBlockConnectorMode = "all" | "none" | "first" | "center";

/** Layout policies for one independent side-block column. */
export interface SideBlockColumnOptions {
  /** Alignment of an isolated item to its anchor row. */
  readonly alignment?: "center" | "top";
  /** Signed CSS pixel distance from the editor edge to the nearest side-block edge. */
  readonly offset?: number;
  /** Direction in which overlapping items are displaced. */
  readonly overlap?: "down" | "uniform";
}

/** Optional policies for the left and right side-block columns. */
export type SideBlockLayoutOptions = {
  /** Connector layout for side items; defaults to the first mounted card. */
  readonly connectors?: SideBlockConnectorMode;
  /** Policies for left-side items. */
  readonly left?: SideBlockColumnOptions;
  /** Policies for right-side items. */
  readonly right?: SideBlockColumnOptions;
};

/** Viewport coordinates needed to calculate connector endpoints. */
type SideBlockConnectorBounds = Pick<DOMRectReadOnly, "bottom" | "left" | "right" | "top">;

/** Inputs for one side item's connector path. */
interface SideBlockConnectorPathInput {
  /** Anchor row bounds from the current layout pass. */
  readonly anchor: SideBlockConnectorBounds;
  /** Measured card bounds in rendered order. */
  readonly cards: readonly SideBlockConnectorBounds[];
  /** Side item bounds from the current layout pass. */
  readonly item: SideBlockConnectorBounds;
  /** Anchor row center in item-local coordinates. */
  readonly anchorY: number;
  /** Selected connector layout. */
  readonly mode: SideBlockConnectorMode;
  /** Physical side occupied by the item. */
  readonly placement: "left" | "right";
}

/**
 * Builds connector curves from selected card geometry to the anchor row.
 *
 * Non-disabled modes fall back to the item bounds when a lightweight renderer
 * has no cards. Center mode uses the union's page-facing edge and outer vertical
 * midpoint, while all mode retains one curve per card.
 *
 * @param input - Current item, card, and anchor geometry.
 * @param input.anchor - Anchor row bounds from the current layout pass.
 * @param input.anchorY - Anchor row center in item-local coordinates.
 * @param input.cards - Measured card bounds in rendered order.
 * @param input.item - Side item bounds from the current layout pass.
 * @param input.mode - Connector layout selected by the extension.
 * @param input.placement - Physical side occupied by the item.
 * @returns One SVG path containing the selected curves, or undefined when disabled.
 */
export function getSideBlockConnectorPath({
  anchor,
  anchorY,
  cards,
  item,
  mode,
  placement,
}: SideBlockConnectorPathInput): string | undefined {
  if (mode === "none") {
    return undefined;
  }
  const targets = cards.length ? cards : [item];
  let selected = targets;
  if (mode === "center") {
    selected = [getBoundsUnion(targets)];
  } else if (mode === "first") {
    selected = [targets[0]!];
  }
  const endX = (placement === "left" ? anchor.left : anchor.right) - item.left;
  return selected
    .map((bounds) => {
      const startX = (placement === "left" ? bounds.right : bounds.left) - item.left;
      const startY = (bounds.top + bounds.bottom) / 2 - item.top;
      const middleX = (startX + endX) / 2;
      return `M ${startX} ${startY} C ${middleX} ${startY}, ${middleX} ${anchorY}, ${endX} ${anchorY}`;
    })
    .join(" ");
}

/**
 * Encloses every supplied rectangle without depending on equal card sizes.
 *
 * @param bounds - Non-empty card or item bounds.
 * @returns The smallest axis-aligned rectangle containing every input.
 */
function getBoundsUnion(bounds: readonly SideBlockConnectorBounds[]): SideBlockConnectorBounds {
  let { bottom, left, right, top } = bounds[0]!;
  for (let index = 1; index < bounds.length; index += 1) {
    const current = bounds[index]!;
    bottom = Math.max(bottom, current.bottom);
    left = Math.min(left, current.left);
    right = Math.max(right, current.right);
    top = Math.min(top, current.top);
  }
  return { bottom, left, right, top };
}

/** Geometry needed to place one item relative to its anchor row. */
interface SideBlockLayoutItem {
  /** Stable item identity used in the returned map. */
  readonly id: string;
  /** Column occupied by the item, or both columns for a barrier. */
  readonly placement: SideBlockPlacement;
  /** Anchor row's top offset. */
  readonly top: number;
  /** Anchor row's bottom offset. */
  readonly bottom: number;
  /** Outer height of the side item. */
  readonly height: number;
}

/** Contiguous items sharing one offset in the uniform layout. */
interface UniformGroup {
  /** First item index included by the group. */
  readonly start: number;
  /** Index after the last item included by the group. */
  readonly end: number;
  /** Sum of transformed ideal tops used to center the group. */
  readonly idealOffsetTotal: number;
  /** Shared transformed top after collision resolution. */
  readonly offset: number;
}

/**
 * Places side items in visual anchor order without overlapping their columns.
 *
 * Left and right columns are independent except for full-width items. A
 * full-width item follows its anchor row and all earlier items, then prevents
 * later items from crossing it.
 *
 * @param items - Items sorted by visual anchor row and stable record order.
 * @param layout - Per-column alignment and collision policies.
 * @returns Top offsets keyed by stable item identity.
 */
export function getSideBlockTops(
  items: readonly SideBlockLayoutItem[],
  layout: SideBlockLayoutOptions = {},
): Map<string, number> {
  const tops = new Map<string, number>();
  let segment: SideBlockLayoutItem[] = [];
  let barrierBottom: number | undefined;
  for (const item of items) {
    if (item.placement !== "full") {
      segment.push(item);
      continue;
    }
    barrierBottom = placeSegment(segment, layout.left, layout.right, barrierBottom, tops);
    const afterPrior = barrierBottom === undefined ? -Infinity : barrierBottom + SIDE_BLOCK_GAP;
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
  items: readonly SideBlockLayoutItem[],
  leftOptions: SideBlockColumnOptions | undefined,
  rightOptions: SideBlockColumnOptions | undefined,
  barrierBottom: number | undefined,
  tops: Map<string, number>,
): number | undefined {
  const minimumTop = barrierBottom === undefined ? undefined : barrierBottom + SIDE_BLOCK_GAP;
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
  items: readonly SideBlockLayoutItem[],
  options: SideBlockColumnOptions | undefined,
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
    const afterPrior = bottom === undefined ? -Infinity : bottom + SIDE_BLOCK_GAP;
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
 * @param alignToTop - Whether ideal tops use the anchor top instead of its center.
 * @param minimumTop - Top boundary imposed by a preceding full-width item.
 * @param tops - Result map updated with placed offsets.
 * @returns Bottom of the final item.
 */
function placeUniformColumn(
  items: readonly SideBlockLayoutItem[],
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
    prefix += items[index]!.height + SIDE_BLOCK_GAP;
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
 * @param alignToTop - Whether to use row-top instead of row-center alignment.
 * @returns Ideal top before collision resolution.
 */
function getIdealTop(item: SideBlockLayoutItem, alignToTop: boolean): number {
  if (alignToTop) {
    return item.top;
  }
  return (item.top + item.bottom - item.height) / 2;
}
