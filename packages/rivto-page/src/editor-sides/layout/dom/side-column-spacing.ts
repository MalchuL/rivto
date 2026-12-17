/** Share overflow space between adjacent blocks and restore authored styles on teardown. */
import { getBlockGapAfter } from "./utils/block-gap";
import {
  captureInlineProperty,
  restoreInlineProperty,
  setInlinePixelValue,
} from "./utils/inline-style-property";
import type { PositionedSideItem, TrackedInlineProperty } from "./types";

/**
 * Describes a block's margin before a side item needed extra space.
 *
 * The inherited `originalValue` and `originalPriority` preserve the original inline declaration.
 * `requestedPixels` and `serializedValue` describe the last temporary write and how the
 * browser stored it. `originalPixels` includes the effect of stylesheets. For example,
 * a block with no inline margin may already have 8px from a CSS class. Adding
 * 20px of space should give it 28px until the original style is restored.
 */
type SavedBlockMargin = TrackedInlineProperty & {
  /** Computed margin before the layout added reserved space, in CSS pixels. */
  readonly originalPixels: number;
};

/**
 * Contains the saved margins for blocks in one Page, keyed by their DOM elements.
 * The top and bottom maps are separate because a note can require room on just
 * one side. Each entry preserves the original margin across repeated measurements.
 */
type SavedBlockMargins = Record<"margin-top" | "margin-bottom", Map<HTMLElement, SavedBlockMargin>>;

/**
 * Makes room for side items by temporarily adjusting block margins and the
 * minimum height of the Page container. One instance belongs to one mounted
 * layout. Call `restore()` when that layout stops observing the Page.
 */
export class SideColumnSpacing {
  private readonly savedMargins: SavedBlockMargins = {
    "margin-top": new Map(),
    "margin-bottom": new Map(),
  };
  private readonly savedMinHeight: TrackedInlineProperty;

  /**
   * Captures the boundary's authored minimum height before applying any layout reservations.
   *
   * @param layoutContainer - Positioning boundary whose overflow height is owned until this layout is disposed.
   */
  constructor(private readonly layoutContainer: HTMLElement) {
    this.savedMinHeight = captureInlineProperty(layoutContainer.style, "min-height");
  }

  /**
   * Reserves block space for positioned components and retains room for overflow.
   *
   * If a left note extends 20px below a block and a right note extends 30px,
   * that block needs 30px of extra space. The same rule applies above it.
   * For blocks that remain mounted, the original margins stay available even
   * when a measurement temporarily requires no extra space. The container
   * returns to its original minimum height when no item needs extra room.
   *
   * @param positionedItems - Mounted items in their column and anchor list order,
   * each with its ideal and final offsets relative to the positioning container.
   * @returns Whether a block margin changed and another measurement is needed.
   */
  apply(positionedItems: readonly PositionedSideItem[]): boolean {
    const extraSpaceAbove = new Map<HTMLElement, number>();
    const extraSpaceBelow = new Map<HTMLElement, number>();
    const mountedBlocks = new Set<HTMLElement>();
    let containerMinHeight = 0;

    for (const item of positionedItems) {
      const { anchor, height, idealTop, top } = item;
      const { blockShell, blockTop, blockBottom } = anchor;
      mountedBlocks.add(blockShell);
      if (item.reserveSpace) {
        // Reserving a collision shift would move the next anchor and feed that shift
        // back into the next pass. The ideal top retains the stack's internal gaps.
        const idealBottom = idealTop + height;
        // Cards on the same block share the space beyond each edge.
        extraSpaceAbove.set(
          blockShell,
          Math.max(extraSpaceAbove.get(blockShell) ?? 0, blockTop - idealTop),
        );
        extraSpaceBelow.set(
          blockShell,
          Math.max(extraSpaceBelow.get(blockShell) ?? 0, idealBottom - blockBottom),
        );
        // The container still needs to fit the final, collision-adjusted position.
        containerMinHeight = Math.max(containerMinHeight, top + height);
      }
    }
    mergeSharedBlockGaps(extraSpaceAbove, extraSpaceBelow, mountedBlocks);
    this.saveOriginalMargins("margin-top", extraSpaceAbove);
    this.saveOriginalMargins("margin-bottom", extraSpaceBelow);
    const topMarginsChanged = this.updateBlockMargins("margin-top", extraSpaceAbove, mountedBlocks);
    const bottomMarginsChanged = this.updateBlockMargins(
      "margin-bottom",
      extraSpaceBelow,
      mountedBlocks,
    );
    if (containerMinHeight > 0) {
      setInlinePixelValue(
        this.layoutContainer.style,
        "min-height",
        containerMinHeight,
        this.savedMinHeight,
      );
    } else {
      restoreInlineProperty(this.layoutContainer.style, "min-height", this.savedMinHeight);
    }
    return topMarginsChanged || bottomMarginsChanged;
  }

  /**
   * Restores the inline block margins and boundary minimum height saved by this Page occurrence.
   *
   * @returns Restores each touched block and the boundary to their previous inline values and priorities.
   */
  restore(): void {
    for (const property of ["margin-top", "margin-bottom"] as const) {
      for (const [block, savedMargin] of this.savedMargins[property]) {
        restoreInlineProperty(block.style, property, savedMargin);
      }
      this.savedMargins[property].clear();
    }
    restoreInlineProperty(this.layoutContainer.style, "min-height", this.savedMinHeight);
  }

  /**
   * Reads authored margins before either edge writes a generated style.
   *
   * @param property - CSS property for the requested block edge.
   * @param extraSpaceByBlock - Needed overflow by mounted margin owner.
   * @returns Saves each original inline value, priority and computed margin once.
   */
  private saveOriginalMargins(
    property: keyof SavedBlockMargins,
    extraSpaceByBlock: Map<HTMLElement, number>,
  ): void {
    const savedMargins = this.savedMargins[property];
    for (const [block, extraPixels] of extraSpaceByBlock) {
      if (extraPixels > 0 && !savedMargins.has(block)) {
        savedMargins.set(block, {
          ...captureInlineProperty(block.style, property),
          originalPixels: parseFloat(getComputedStyle(block).getPropertyValue(property)) || 0,
        });
      }
    }
  }

  /**
   * Applies reserved space while retaining and restoring each block's original margin.
   *
   * The active layout retains each original inline margin for restoration.
   *
   * @param property - CSS margin property for the edge being reserved.
   * @param extraSpaceByBlock - Extra margin needed for each reserved side item.
   * @param mountedBlocks - Blocks whose side items remain mounted.
   * @returns Whether any inline block margin changed.
   */
  private updateBlockMargins(
    property: keyof SavedBlockMargins,
    extraSpaceByBlock: Map<HTMLElement, number>,
    mountedBlocks: Set<HTMLElement>,
  ): boolean {
    const savedMargins = this.savedMargins[property];
    let changed = false;
    for (const [block, savedMargin] of savedMargins) {
      const extraPixels = extraSpaceByBlock.get(block) ?? 0;
      if (extraPixels > 0) {
        const marginPixels = savedMargin.originalPixels + extraPixels;
        if (setInlinePixelValue(block.style, property, marginPixels, savedMargin)) {
          changed = true;
        }
      } else if (restoreInlineProperty(block.style, property, savedMargin)) {
        changed = true;
      }
      if (!mountedBlocks.has(block)) {
        savedMargins.delete(block);
      }
    }
    return changed;
  }
}

/**
 * Reserves a gap between adjacent blocks once. If the upper block needs 20px
 * below it and the lower block needs 30px above it, the shared gap needs 30px.
 *
 * An inserted sibling changes adjacency on the next pass. The original items
 * stay attached to their own blocks even when a shared gap is reserved once.
 *
 * @param extraSpaceAbove - Upper overflow per anchor, consumed when the preceding shell owns the gap.
 * @param extraSpaceBelow - Lower overflow per anchor, merged onto the outermost boundary owner.
 * @param mountedBlocks - Active block shells, extended with ancestor margin owners.
 * @returns Updates both maps to charge only the largest reservation at each boundary.
 */
function mergeSharedBlockGaps(
  extraSpaceAbove: Map<HTMLElement, number>,
  extraSpaceBelow: Map<HTMLElement, number>,
  mountedBlocks: Set<HTMLElement>,
): void {
  for (const [block, spaceBelow] of extraSpaceBelow) {
    if (spaceBelow <= 0) {
      continue;
    }
    const { blockAbove, blockBelow } = getBlockGapAfter(block);
    mountedBlocks.add(blockAbove);
    if (blockAbove !== block) {
      extraSpaceBelow.delete(block);
    }
    const spaceAboveNextBlock = blockBelow ? (extraSpaceAbove.get(blockBelow) ?? 0) : 0;
    extraSpaceBelow.set(
      blockAbove,
      Math.max(extraSpaceBelow.get(blockAbove) ?? 0, spaceBelow, spaceAboveNextBlock),
    );
    if (blockBelow) {
      extraSpaceAbove.delete(blockBelow);
    }
  }
}
