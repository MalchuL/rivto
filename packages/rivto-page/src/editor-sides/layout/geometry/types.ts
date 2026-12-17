/**
 * Describes the document block that a side item belongs to, called its anchor.
 * It contains the block ID and two pairs of vertical coordinates. One pair
 * describes the block's own row. The other describes the whole visible block.
 *
 * To center a note beside a paragraph, use the paragraph's own row. To place
 * the note below the paragraph and all its visible children, use the whole block.
 * These edges can differ when a block has padding or contains nested blocks.
 *
 * All four edges are distances in CSS pixels from the top of the layout
 * container. The side item's height is measured separately. Its position
 * is calculated after the column's alignment and spacing rules are known.
 *
 * ```text
 * 0 px ───────────────── top of positioning container ───────────────
 *
 *                 item.anchor                       item
 * blockTop    ┌──────────────────────────┐
 * rowTop      │ ┌──────────────────────┐ │     ┌──────────────┐ ┬
 *             │ │ Anchor row           │ │     │              │ │
 * rowBottom   │ └──────────────────────┘ │     │ Side item    │ │ height
 *             │     ┌──────────────────┐ │     │              │ │
 *             │     │ Child row        │ │     └──────────────┘ ┴
 *             │     └──────────────────┘ │
 * blockBottom └──────────────────────────┘
 * ```
 */
export interface BlockAnchorMeasurement {
  /** Document block ID. Side items with this ID in the same column form one ordered list. */
  readonly id: string;
  /** Where the block's own row starts, in CSS pixels from the top of the layout container. */
  readonly rowTop: number;
  /** Where that row ends, measured from the same origin and excluding child blocks. */
  readonly rowBottom: number;
  /** Top edge of the outer element containing the row and its visible children. */
  readonly blockTop: number;
  /** Bottom edge of the outer element, below the last visible child if there is one. */
  readonly blockBottom: number;
}

/**
 * Describes a single side item before its vertical position is calculated.
 *
 * The column needs the item's ID, its rendered height in CSS pixels and the
 * ID and vertical bounds of its document block (`anchor`). For example, a
 * 50px note beside a paragraph has `height: 50` even if the paragraph's
 * own row is only 30px tall.
 *
 * Two notes beside the same paragraph have separate IDs and may have different
 * heights. They share the paragraph's measurements through `anchor`. The layout
 * uses their order in the column to decide which note goes first.
 */
export interface SideColumnItemMeasurement {
  /** Stable ID of the side item. Use it to look up this item's calculated position. */
  readonly id: string;
  /** Height of the rendered side item in CSS pixels, excluding the gap to the next item. */
  readonly height: number;
  /** Block ID and edges of its own row and entire visible subtree, shared by items beside that block. */
  readonly anchor: BlockAnchorMeasurement;
}

/**
 * Describes where the top edge of one side item would fall beside its
 * block (`idealTop`) and where the column will actually display it (`top`).
 *
 * Both values are in CSS pixels from the top of the layout container. They
 * are equal when the item stays aligned with its block. If a note would cover
 * another note, the column may move it up or down. Only `top` reflects that move.
 */
export interface SideItemPosition {
  /**
   * Vertical position relative to the layout container before resolving
   * collisions with items attached to other blocks.
   *
   * Alignment determines where the first item starts. Each subsequent item
   * attached to the same block starts one gap below the previous item's bottom.
   * For example, if the first item starts at 100px and is 50px tall, a 10px
   * gap puts the second item at 100 + 50 + 10 = 160px.
   */
  readonly idealTop: number;
  /**
   * Where to draw the item after accounting for items attached to other blocks.
   * For example, if the previous note ends at 50px and the gap is 10px, the
   * "down" rule moves a note with an idealTop of 30px to a top of 60px.
   */
  readonly top: number;
}

/**
 * Represents all side items attached to one document block in one column.
 * The column moves them together as a stack, keeping their order and gaps.
 *
 * ```text
 * Document             Side column
 *
 * ┌──────────────┐     ┌──────────────┐ ─┐
 * │ Block A      │     │ Comment      │  │
 * └──────────────┘     └──────────────┘  │
 *                             ↕ gap      │ SideItemStack A
 *                      ┌──────────────┐  │
 *                      │ Button       │  │
 *                      └──────────────┘ ─┘
 *
 * ┌──────────────┐     ┌──────────────┐ ─┐
 * │ Block B      │     │ Note         │  │ SideItemStack B
 * └──────────────┘     └──────────────┘ ─┘
 * ```
 *
 * For example, a 30px comment and a 50px button with an 8px gap occupy 88px.
 * To center them beside the block, align the middle of those 88px with the
 * middle of the block's row.
 */
export type SideItemStack = {
  /** ID and vertical bounds of the document block that all items in this stack follow. */
  readonly anchor: BlockAnchorMeasurement;
  /** Measurements in the order chosen for this block, even when other stacks may overlap it. */
  readonly items: SideColumnItemMeasurement[];
  /** Total height in CSS pixels, including gaps between items and excluding space outside the stack. */
  height: number;
};
