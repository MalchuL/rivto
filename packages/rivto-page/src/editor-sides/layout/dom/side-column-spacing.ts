/** Temporary CSS margins for neighboring blocks and minimum height for the Page container. */
import {
  getBlockGapAfter,
  captureInlineProperty,
  restoreInlineProperty,
  setInlinePixelValue,
} from "./utils";
import type { PositionedSideItem, TrackedInlineProperty } from "./internal-types";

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
 * Moves document blocks apart when a note beside a block is taller than the block itself.
 *
 * A note positioned outside normal document flow can extend past its paragraph
 * without pushing the next paragraph down. This class adds the missing distance
 * to the block's CSS margins. It also sets the Page container's minimum height
 * so the last note can extend below the last paragraph.
 *
 * The layout observer creates one instance per mounted Page, calls `apply()`
 * after each measurement and calls `restore()` when observation stops.
 */
export class SideColumnSpacing {
  /** Original margins for each block whose top or bottom spacing this layout has changed. */
  private readonly savedMargins: SavedBlockMargins = {
    "margin-top": new Map(),
    "margin-bottom": new Map(),
  };
  /** Inline min-height and priority to restore when the last note stops needing space. */
  private readonly savedMinHeight: TrackedInlineProperty;

  /**
   * Saves the container's original inline `min-height` and its CSS priority.
   *
   * Block margins are saved later, when an item first needs extra space at
   * that edge. Creating this object leaves all styles unchanged.
   *
   * @param layoutContainer - Element whose top is the origin of the item coordinates.
   * Its minimum height can change until the Page stops observing the layout.
   */
  constructor(private readonly layoutContainer: HTMLElement) {
    this.savedMinHeight = captureInlineProperty(layoutContainer.style, "min-height");
  }

  /**
   * Updates the CSS margins around document blocks and the minimum height of
   * the Page container using the latest positions of all side items.
   *
   * Suppose a 30px paragraph has an 80px note aligned with its top. The note
   * extends 50px below the paragraph. Adding 50px to the paragraph's existing
   * `margin-bottom` moves the next block down while the paragraph stays 30px tall.
   *
   * ```text
   *      Before apply()                 After apply()
   *  0   ┌─────────┐  ┌─────────┐       ┌─────────┐  ┌─────────┐
   *      │ Block A │  │         │       │ Block A │  │         │
   * 30   └─────────┘  │ Note A  │       └─────────┘  │ Note A  │
   *      ┌─────────┐  │         │            ↕       │         │
   *      │ Block B │  │         │        50px extra  │         │
   *      └─────────┘  │         │            ↕       │         │
   * 80                └─────────┘       ┌─────────┐  └─────────┘
   *                                     │ Block B │
   *                                     └─────────┘
   * ```
   *
   * For each item with `reserveSpace`, compare its preferred position with the
   * outer edges of its block, including visible children. A note from 80px to
   * 160px beside a block from 100px to 130px needs 20px above and 30px below.
   * If several columns use the same edge, the largest request wins. Adjacent
   * blocks can also share a single gap.
   *
   * Block margins use `idealTop` so a shift to avoid another note does not move
   * the document again. The container's `min-height` uses the largest final
   * `top + height` among items that request space, so it reaches the lowest note.
   *
   * @param positionedItems - All mounted items from one measurement of this Page,
   * in column and item order. Passing an empty list restores the original margins
   * and minimum height. Items with `reserveSpace` set to false add no extra space.
   * @returns True if a block margin changed or was restored. The observer then
   * measures again because later rows may have moved. A change to the container's
   * minimum height alone does not set this flag.
   */
  apply(positionedItems: readonly PositionedSideItem[]): boolean {
    const extraSpaceAbove = new Map<HTMLElement, number>();
    const extraSpaceBelow = new Map<HTMLElement, number>();
    const mountedBlocks = new Set<HTMLElement>();
    let containerMinHeight = 0;
    for (const item of positionedItems) {
      const { anchor, height, idealTop, top } = item;
      const { blockShell, blockTop, blockBottom } = anchor;
      // Keep the original margins while the block is mounted, even if it switches to "flow".
      mountedBlocks.add(blockShell);
      if (item.reserveSpace) {
        // Reserving a collision shift would move the next anchor and feed that shift
        // back into the next pass. The ideal top retains the stack's internal gaps.
        const idealBottom = idealTop + height;
        // Start at zero so an item inside the block cannot shrink an existing margin.
        // Left and right notes share each edge, so take the largest excess on each side.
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
    this.mergeSharedBlockGaps(extraSpaceAbove, extraSpaceBelow, mountedBlocks);
    // Read both original margins before the first CSS write can change the layout.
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
   * Removes the temporary spacing when the Page stops observing its side columns.
   *
   * Restores each saved `margin-top`, `margin-bottom` and the container's
   * `min-height`, including original units and `!important` priorities. If a
   * property originally came from a stylesheet, removing the temporary inline
   * value lets the stylesheet take effect again.
   *
   * @returns Restores the original inline styles and releases the saved references
   * to block elements, including blocks that have already left the DOM.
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
   * Saves a block's starting margin the first time a note needs room on this edge.
   *
   * The computed pixel value includes stylesheet rules. The original inline value
   * and priority let us undo the change exactly. Read both edges before changing
   * either one, and keep the saved values across repeated measurements.
   *
   * For example, adding 50px to an 8px margin produces 58px. Reading that 58px
   * as the starting margin on the next pass would incorrectly increase it to 108px.
   *
   * @param property - Which edge to read, `margin-top` or `margin-bottom`.
   * @param extraSpaceByBlock - Additional CSS pixels needed at that edge of each block.
   * @returns Saves the original values once per block and edge with a positive request.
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
   * Writes the original margin plus the extra pixels required at one edge of each block.
   *
   * If a note shrinks or disappears, restore the original inline value when no
   * extra space is needed. A block still in use keeps its saved starting margin
   * in case the note expands again. Once the block leaves the layout, release
   * its saved entry after restoring its style.
   *
   * @param property - Which edge to update, `margin-top` or `margin-bottom`.
   * @param extraSpaceByBlock - Extra CSS pixels per block after combining requests
   * from all columns. A missing entry means this edge needs no extra space.
   * @param mountedBlocks - Blocks with mounted items and parents that supply a shared margin.
   * @returns True if writing or restoring a margin changed the inline CSS value or priority.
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

  /**
   * Combines requests for the same gap between two neighboring document blocks.
   *
   * If a note beside A extends 20px below it and a note beside B extends 30px
   * above it, both can use the same 30px. Adding both margins would create 50px.
   *
   * ```text
   * ┌─ Block A ─┐   extraSpaceBelow[A] = 20px
   * └───────────┘
   *       ↕         30px added to A's bottom margin
   * ┌───────────┐
   * └─ Block B ─┘   extraSpaceAbove[B] = 30px
   * ```
   *
   * Store the larger request below A and remove the matching request above B.
   * If A is the last child in an outline, the outer parent can supply the bottom
   * margin so adding space does not increase the measured height of that parent.
   * Recheck neighbors on every pass because inserting a block changes which
   * gap is shared. Each note stays attached to its original block.
   *
   * @param extraSpaceAbove - Extra pixels requested above each block. Entries
   * covered by a preceding block's bottom margin are removed in place.
   * @param extraSpaceBelow - Extra pixels requested below each block. Shared
   * requests move to the block that will receive the bottom margin.
   * @param mountedBlocks - Also keeps any parent that now supplies a bottom margin.
   * @returns Updates both maps and the set of blocks without writing CSS.
   */
  private mergeSharedBlockGaps(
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
}
