import type { SideBlockPlacement } from "../side-blocks/side-blocks-store";

/** Implicit layer shared by items without an explicit assignment. */
const DEFAULT_LAYERS = [undefined] as const;

/** Inputs needed to reserve space in a layer. */
export interface LayeredSideBlock {
  /** Stable item ID used in the resulting position map. */
  readonly id: string;
  /** Physical side, or full width across both sides. */
  readonly placement: SideBlockPlacement;
  /** Item height in CSS pixels. */
  readonly height: number;
  /** Nonempty list of host-defined layers, or undefined for the implicit layer. */
  readonly layers?: readonly string[];
}

/**
 * Places each item below the occupied bounds of every layer it shares.
 *
 * A full-width item collides with all placements in its layers. An item on
 * either side collides with full-width items and items on that same side.
 *
 * @param items - Items in visual anchor order, with stable order at equal positions.
 * @param preferredTop - Reads each item's desired top before collision handling.
 * @param gap - Minimum separation in CSS pixels between colliding items.
 * @returns One top offset per item, in the same order as the input.
 */
export function getLayeredSideBlockTops<T extends LayeredSideBlock>(
  items: readonly T[],
  preferredTop: (item: T) => number,
  gap: number,
): Map<string, number> {
  const bottoms = new Map<string | undefined, Partial<Record<SideBlockPlacement, number>>>();
  const tops = new Map<string, number>();
  for (const item of items) {
    const layers = item.layers ?? DEFAULT_LAYERS;
    let top = preferredTop(item);
    for (const layer of layers) {
      const occupied = bottoms.get(layer);
      if (!occupied) {
        continue;
      }
      if (item.placement === "full") {
        top = Math.max(
          top,
          (occupied.left ?? -Infinity) + gap,
          (occupied.right ?? -Infinity) + gap,
        );
      }
      top = Math.max(
        top,
        (occupied.full ?? -Infinity) + gap,
        (occupied[item.placement] ?? -Infinity) + gap,
      );
    }
    for (const layer of layers) {
      const occupied = bottoms.get(layer) ?? {};
      occupied[item.placement] = top + item.height;
      bottoms.set(layer, occupied);
    }
    tops.set(item.id, top);
  }
  return tops;
}
