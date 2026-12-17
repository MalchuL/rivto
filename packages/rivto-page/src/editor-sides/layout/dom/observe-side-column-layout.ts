/** Coordinate measurements and temporary block spacing for one mounted Page. */
import type { SideColumnSnapshot } from "../../types";
import { SideColumnSpacing } from "./side-column-spacing";
import { measureSideColumnLayout } from "./measure-side-column-layout";
import type { MeasuredSideItem, SideLayoutContext } from "./types";

/**
 * Tracks only the current side item elements and block regions, including shared anchors once.
 *
 * @param resizeObserver - Observer owned by this Page layout.
 * @param observedElements - Elements tracked during the previous pass, updated in place.
 * @param context - Page surface and container that remain mounted between passes.
 * @param measuredItems - Items with a mounted side item element and a visible anchor.
 * @returns Stops observing detached elements and starts observing new ones.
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
