/** DOM elements and column settings the layout controller supplies to position side items on one Page. */
import type { BlockLayoutRegions } from "../../../presentation/components/block-layout/block-layout-regions";
import type { SideColumnLayoutRegistration } from "../types";

/**
 * Describes the part of a mounted Page used to position its side columns.
 * It contains the common positioning container, the editor root, a lookup for
 * block elements, the settings and ordered items for each column and the live
 * DOM elements for the wrappers selected by the renderer.
 *
 * To place a note beside a paragraph, read the column's registered rules and items,
 * the paragraph in `blockRegions` by block ID and the note in `sideItemElements`
 * by item ID. The view owns the elements and registers them with the
 * `SideColumnLayoutController` as they mount. The layout controller updates the maps on
 * registration and unmount. The observer reads them each time it measures
 * the Page, including when a column changes its rules or its item order between measurements.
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
export interface SideColumnLayoutContext {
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
  /** Rules and item order by column ID. Only columns mounted by the anchored bridge register here. */
  readonly sideColumnLayouts: ReadonlyMap<string, SideColumnLayoutRegistration>;
  /** DOM wrapper for each mounted note or button, keyed by its item ID in the column snapshot. */
  readonly sideItemElements: ReadonlyMap<string, HTMLElement>;
}
