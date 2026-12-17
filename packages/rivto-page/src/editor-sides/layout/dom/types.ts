/** DOM elements, measurements and temporary CSS values for the side columns of one Page. */
import type { BlockLayoutRegions } from "../../../presentation/components/block-layout/block-layout-regions";
import type {
  BlockAnchorMeasurement,
  SideColumnItemMeasurement,
  SideItemPosition,
} from "../geometry/types";
import type { SideColumnLayout } from "../types";

/**
 * Describes the part of a mounted Page used to position its side columns.
 * It contains the common positioning container, the editor root, a lookup for
 * block elements, the settings for each column and the elements for its items.
 *
 * To place a note beside a paragraph, look up the column's rules by column ID,
 * the paragraph in `blockRegions` by block ID and the note in `sideItemElements`
 * by item ID. The view owns the elements and updates the maps as they mount
 * and unmount. The layout reads them each time it measures the Page.
 *
 * Measure all vertical positions from the top of `layoutContainer`. Look for
 * blocks and observe document changes only inside this Page's `editorSurface`.
 *
 * ```text
 * Viewport Y
 *   100px   ┌─ layoutContainer ────────────────────────────────┐  top = 0
 *           │                                                  │
 *   120px   │  Left column    ┌ editorSurface ┐  Right column  │
 *           │                 │               │                │
 *   150px   │  ┌─────────┐    │ ┌───────────┐ │                │  top = 50
 *           │  │ Item A  │    │ │ Block A   │ │                │
 *           │  └─────────┘    │ └───────────┘ │                │
 *           │                 │ ┌───────────┐ │  ┌─────────┐   │
 *           │                 │ │ Block B   │ │  │ Item B  │   │
 *           │                 │ └───────────┘ │  └─────────┘   │
 *           │                 └───────────────┘                │
 *           └──────────────────────────────────────────────────┘
 * ```
 *
 * With top alignment, Item A starts 150 − 100 = 50 CSS pixels below the
 * container's top, even though Block A starts only 30px below the surface's top.
 */
export interface SideLayoutContext {
  /** Element whose top edge is zero for every side column, even when the editor starts lower. */
  readonly layoutContainer: HTMLElement;
  /** Root element of the editor that renders the document blocks for this Page. */
  readonly editorSurface: HTMLElement;
  /**
   * Lookup for the DOM elements of a document block by its ID and the part to measure.
   * The editor owns these registrations. Side columns only read them.
   *
   * For each blockAnchorId, find the block's shell within `editorSurface`, then
   * its own row within that shell. The row supplies rowTop and rowBottom for
   * alignment. The shell supplies blockTop and blockBottom for placement
   * before or after the visible subtree and for reserving extra space.
   *
   * ```text
   *               ┌─ editorSurface ───────────────────┐
   * blockTop    → │ ┌─ shell (A) ───────────────────┐ │
   * rowTop      → │ │ ┌─ row (A) ─────────────────┐ │ │
   *               │ │ │ Parent block content      │ │ │
   * rowBottom   → │ │ └───────────────────────────┘ │ │
   *               │ │   ┌─ shell (B) ─────────────┐ │ │
   *               │ │   │ row (B) · child of A    │ │ │
   *               │ │   └─────────────────────────┘ │ │
   * blockBottom → │ └───────────────────────────────┘ │
   *               └───────────────────────────────────┘
   * ```
   *
   * If either region is missing, skip positioning the side item for this
   * pass. Its attachment survives a virtual unmount or a collapsed ancestor.
   */
  readonly blockRegions: { readonly get: BlockLayoutRegions["get"] };
  /** Rules for each mounted column, keyed by column ID. A column without rules is skipped. */
  readonly sideColumnLayouts: ReadonlyMap<string, SideColumnLayout>;
  /** DOM wrapper for each mounted note or button, keyed by its item ID in the column snapshot. */
  readonly sideItemElements: ReadonlyMap<string, HTMLElement>;
}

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
