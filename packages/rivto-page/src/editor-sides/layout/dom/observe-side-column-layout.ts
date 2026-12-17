/** Coordinate measurements and temporary block spacing for one mounted Page. */
import type { SideColumnSnapshot } from "../../types";
import { SideColumnSpacing } from "./side-column-spacing";
import { measureSideColumnLayout } from "./measure-side-column-layout";
import type { MeasuredSideItem } from "./internal-types";
import type { SideLayoutContext } from "./types";

/**
 * Reports the top position of each mounted side item immediately, then again
 * when document content or element sizes change. For example, expanding a
 * comment can move the notes below it without changing their document blocks.
 *
 * Multiple changes before the next animation frame share one measurement.
 * If a new margin moves later rows, the following frame measures them again.
 * The view replaces this subscription when the item list or column rules change.
 *
 * @param sideColumnSnapshots - Item order captured for this subscription.
 * @param context - Page elements and live side item elements borrowed from the view.
 * @param onLayout - Receives container-relative tops by item ID, omitting unmounted anchors.
 * @returns Disposer cancelling pending work, disconnecting observers and restoring authored styles.
 * @throws Propagates initial measurement or publication errors after releasing the observers.
 */
export function observeSideColumnLayout(
  sideColumnSnapshots: readonly SideColumnSnapshot[],
  context: SideLayoutContext,
  onLayout: (topsByItemId: ReadonlyMap<string, number>) => void,
): () => void {
  const columnSpacing = new SideColumnSpacing(context.layoutContainer);
  const observedElements = new Set<Element>();
  return observeLayoutChanges(context.editorSurface, columnSpacing, (resizeObserver) => {
    const positionedItems = measureSideColumnLayout(sideColumnSnapshots, context);
    updateResizeTargets(resizeObserver, observedElements, context, positionedItems);
    const marginsChanged = columnSpacing.apply(positionedItems);
    const topsByItemId = new Map<string, number>();
    for (const { id, top } of positionedItems) {
      topsByItemId.set(id, top);
    }
    onLayout(topsByItemId);
    return marginsChanged;
  });
}

/**
 * Updates which DOM elements the browser watches for size changes after
 * each measurement of the side columns.
 *
 * The browser's built-in ResizeObserver reports changes in width or height.
 * For example, an image can finish loading inside Note A and make it taller
 * without adding any DOM nodes. The observer schedules another measurement
 * so the layout can move Note B down to avoid an overlap.
 *
 * ```text
 * Before the image loads       After the image loads
 * Block A   ┌─ Note A ─┐       Block A   ┌─ Note A ─┐
 *           └──────────┘                 │  image   │
 * Block B   ┌─ Note B ─┐       Block B   │          │
 *           └──────────┘                 └──────────┘
 *                                        ┌─ Note B ─┐
 *                                        └──────────┘
 * ```
 *
 * Moving an element without resizing it does not trigger ResizeObserver.
 * A separate browser API, MutationObserver, schedules measurements when
 * text changes or nodes enter or leave the editor surface. For example,
 * scrolling a virtualized editor can replace Block A with Block C in the DOM.
 * The next measurement tells us which elements to watch from then on.
 *
 * ```text
 * Previous pass       Current pass        Action for each shell, row and note
 * Block A + Note A    absent              unobserve()
 * Block B + Note B    Block B + Note B    keep watching the same DOM nodes
 * absent              Block C + Note C    observe()
 * ```
 *
 * @param resizeObserver - The single browser observer created by
 * observeLayoutChanges for this subscription. Its callback schedules a
 * layout pass on the next animation frame. The subscription disconnects
 * it when observation ends.
 * @param observedElements - DOM nodes this observer already watches. The
 * caller starts with an empty set and reuses it across passes. We update
 * it in place, comparing nodes by identity so a replacement node with the
 * same block ID gets its own observation.
 * @param context - Supplies the editor root (editorSurface) and the shared
 * container for the editor and columns (layoutContainer). We keep watching
 * both for size changes even when no side items can be measured.
 * @param measuredItems - Side items that measureSideColumnLayout could
 * match to mounted blocks in this pass. For each item we watch its own
 * element, the block's row for alignment and the outer shell for changes
 * in the height of the block and its visible children. Items attached to
 * the same block share one observation of its row and one of its shell.
 * @returns Starts watching new nodes, stops watching nodes no longer needed
 * and leaves existing observations in place for nodes still in use.
 */
function updateResizeTargets(
  resizeObserver: ResizeObserver,
  observedElements: Set<Element>,
  context: SideLayoutContext,
  measuredItems: readonly MeasuredSideItem[],
): void {
  const resizeTargets = new Set<Element>([context.editorSurface, context.layoutContainer]);
  for (const { anchor, sideItemElement } of measuredItems) {
    resizeTargets.add(anchor.blockShell);
    resizeTargets.add(anchor.blockRow);
    resizeTargets.add(sideItemElement);
  }
  for (const element of observedElements) {
    if (!resizeTargets.has(element)) {
      resizeObserver.unobserve(element);
      observedElements.delete(element);
    }
  }
  for (const element of resizeTargets) {
    if (!observedElements.has(element)) {
      resizeObserver.observe(element);
      observedElements.add(element);
    }
  }
}

/**
 * Watches the editor for changes to its text and children and the measured
 * elements for changes in size. Both observers request the same pending
 * animation frame so a single edit can trigger only one scheduled pass at a time.
 *
 * @param editorSurface - Editor tree whose structural changes can move anchors.
 * @param columnSpacing - Temporary styles to restore on unmount or setup failure.
 * @param measureLayout - Reads all bounds before writing margins or publishing positions.
 * Receives the resize observer to update and returns whether margins moved rows.
 * @returns Disposer for all observers, pending work and authored styles.
 * @throws Releases resources and propagates errors from the first measurement.
 */
function observeLayoutChanges(
  editorSurface: HTMLElement,
  columnSpacing: SideColumnSpacing,
  measureLayout: (resizeObserver: ResizeObserver) => boolean,
): () => void {
  const resizeObserver = new ResizeObserver(scheduleMeasurement);
  const domChanges = new MutationObserver(scheduleMeasurement);
  let animationFrameId: number | undefined;
  let disposed = false;
  /**
   * Coalesces size and subtree notifications until the next animation frame.
   *
   * @returns Schedules one pass while mounted, ignoring late notifications.
   */
  function scheduleMeasurement(): void {
    if (disposed) {
      return;
    }
    animationFrameId ??= requestAnimationFrame(() => {
      animationFrameId = undefined;
      if (measureLayout(resizeObserver)) {
        scheduleMeasurement();
      }
    });
  }
  /**
   * Releases resources even if the first publication failed.
   *
   * @returns Removes pending and future work and restores the original DOM styles.
   */
  function dispose(): void {
    disposed = true;
    if (animationFrameId !== undefined) {
      cancelAnimationFrame(animationFrameId);
    }
    domChanges.disconnect();
    resizeObserver.disconnect();
    columnSpacing.restore();
  }
  try {
    domChanges.observe(editorSurface, { subtree: true, childList: true, characterData: true });
    if (measureLayout(resizeObserver)) {
      scheduleMeasurement();
    }
    return dispose;
  } catch (error) {
    dispose();
    throw error;
  }
}
