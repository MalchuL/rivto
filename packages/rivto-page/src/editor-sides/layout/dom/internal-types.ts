/** Measurements and temporary CSS values shared by the DOM layout modules. */
import type {
  BlockAnchorMeasurement,
  SideColumnItemMeasurement,
  SideItemPosition,
} from "../geometry";

/**
 * Describes the document block that a side item belongs to while the block is mounted.
 *
 * The inherited `id` identifies the block. `rowTop` and `rowBottom` mark its own
 * row. `blockTop` and `blockBottom` include its visible children. All four values
 * are CSS pixel offsets from the top of the layout container at measurement time.
 * `blockRow` and `blockShell` are the live DOM elements behind those measurements.
 *
 * For example, a comment on the left and a button on the right can point to
 * the same paragraph. Both reuse this object until the next measurement.
 * The layout watches both elements because the row and the whole block can
 * change size independently.
 */
export interface MountedBlockAnchor extends BlockAnchorMeasurement {
  /** Outer element containing the block and its visible children. Extra margins can make room for side items. */
  readonly blockShell: HTMLElement;
  /** Element containing the block's own row. Its height can change even if the outer height stays the same. */
  readonly blockRow: HTMLElement;
}

/**
 * Describes one rendered side item before the column decides where to place it.
 *
 * The inherited `id` identifies the item, and `height` is the height of its
 * DOM wrapper (`sideItemElement`) in CSS pixels. The gap to other items is
 * separate. The `anchor` contains the document block's ID, the edges of its
 * row and outer box, and the two DOM elements used to measure those edges.
 *
 * For a comment beside a paragraph, `id` identifies the comment and
 * `anchor.id` identifies the paragraph. Several comments can share the
 * same anchor while each has its own wrapper and height.
 *
 * Expanding a comment can change the height of its wrapper. The
 * layout watches that wrapper so it can reposition other items in the column
 * even when the paragraph beside the comment has not changed.
 */
export interface MeasuredSideItem extends SideColumnItemMeasurement {
  /** The block this item follows, with separate bounds for its own row and the whole visible subtree. */
  readonly anchor: MountedBlockAnchor;
  /** DOM wrapper whose measured height determines how much room the side item needs. */
  readonly sideItemElement: HTMLElement;
}

/**
 * Describes one side item after the column has calculated its position.
 *
 * The item still has its ID, measured height, DOM wrapper and the measurements
 * and DOM elements of its document block. It now has two vertical positions
 * in CSS pixels from the top of the layout container and a flag, `reserveSpace`.
 *
 * Use `top` to display the item. If the document should make room for it,
 * use `idealTop` and `height` to work out how far it extends past the block.
 * This keeps a move caused by another note out of the block's own margins.
 *
 * With top alignment, two 50px notes, a 10px gap and "down" placement,
 * note B would start at 30px beside its row. It moves to 60px to clear note A.
 *
 * ```text
 *       Document          idealTop (before)         top (after)
 *
 *   0   ┌───────────┐     ┌──────────────┐          ┌──────────────┐
 *       │  Block A  │     │              │          │              │
 *       │           │     │    Note A    │          │    Note A    │
 *  30   ├───────────┤     │   ┌──────────┼───┐      │              │
 *       │  Block B  │     │   │ overlap  │   │      │              │
 *  50   │           │     └───┼──────────┘   │      └──────────────┘ ┬
 *  60   └───────────┘         │    Note B    │      ┌──────────────┐ ┴ 10px gap
 *                             │              │      │              │
 *  80                         └──────────────┘      │    Note B    │
 *                                                   │              │
 *                                                   │              │
 * 110                                               └──────────────┘
 * ```
 *
 * Block B needs 30 + 50 − 60 = 20px of extra space. Using the final top
 * would also reserve the 30px shift caused by A, moving later blocks again.
 * The layout container must still reach note B's final bottom at 110px.
 */
export interface PositionedSideItem extends MeasuredSideItem, SideItemPosition {
  /**
   * True when the column requests "reserve" spacing and the item's CSS position
   * is not "static". A static item already takes up space in the page. A "flow"
   * column always leaves the document's margins alone.
   */
  readonly reserveSpace: boolean;
}

/**
 * Describes one temporary change to an element's inline CSS, such as a
 * block's bottom margin or the minimum height of the layout container.
 *
 * `originalValue` and `originalPriority` describe the original declaration to restore.
 * `requestedPixels` and `serializedValue` describe the most recent layout write.
 * Both are absent until the layout first sets a value in pixels.
 *
 * For example, a block may start with a bottom margin of `1em !important`.
 * The layout can add space in pixels and later restore the original unit and
 * priority. Keeping the browser’s rounded value alongside the requested value
 * also prevents repeated writes when the next measurement gives the same result.
 */
export type TrackedInlineProperty = {
  /** Original inline value, such as "1em", or an empty string if the element had no inline value. */
  readonly originalValue: string;
  /** Original priority, "important" for an !important declaration or an empty string otherwise. */
  readonly originalPriority: string;
  /** Exact number of CSS pixels the layout last requested, absent before its first write. */
  requestedPixels?: number;
  /** Value read back from the browser after that write, for example "12.35px" for 12.345px. */
  serializedValue?: string;
};
