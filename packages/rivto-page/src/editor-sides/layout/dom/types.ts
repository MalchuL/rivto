/** DOM elements and column settings the view supplies to position side items on one Page. */
import type { BlockLayoutRegions } from "../../../presentation/components/block-layout/block-layout-regions";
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

/** Controls layout updates and cleanup for one mounted Page's side columns. */
export interface SideColumnLayoutObserver {
  /**
   * Requests a layout update when column rules change without resizing an
   * element, for example when the gap between notes changes.
   *
   * Repeated requests and browser notifications share one pending animation
   * frame. On that frame the observer measures the mounted items and their
   * anchors using the current rules, adjusts block spacing and the container's
   * minimum height, then reports item positions relative to the container.
   *
   * @returns Queues a frame if none is pending. Requests after disposal are ignored.
   */
  scheduleLayoutUpdate(): void;
  /**
   * Stops observing the editor and releases the space reserved for side items.
   *
   * @returns Cancels the pending frame, disconnects the mutation and resize
   * observers and restores the original block margins and container minimum height.
   * Subsequent calls leave the current styles and any new observer untouched.
   */
  dispose(): void;
}
