/** Coordinate DOM reads, reservations and observers for one mounted side layer. */
import { BLOCK_EDITOR_CLASSES } from "../../presentation/block-editor-classes";
import type { EditorSideConnectorMode } from "../types";
import type { SideColumnSnapshot } from "../columns/side-column";
import { measureEditorSideLayout } from "./dom/measure-editor-side-layout";
import { EditorSideReservations } from "./dom/editor-side-reservations";
import type {
  EditorSideMeasurement,
  EditorSidePosition,
  SideLayoutBounds,
  SideLayoutElements,
} from "./types";

/**
 * Observes one mounted page and releases its temporary layout changes on disposal.
 *
 * @param container - Positioning boundary owned by this view.
 * @param surface - Mounted page surface whose rows serve as anchors.
 * @param columns - Snapshot of column registrations and ordered items.
 * @param elements - Columns and live item elements registered by React within this Page occurrence.
 * @param connectors - Shared connector presentation for the side columns.
 * @param setPositions - Publishes current mounted positions.
 * @param setBounds - Publishes changed viewport coordinates for custom renderers.
 * @returns Disposer for observers, event listeners, and temporary block margins.
 */
export function observeEditorSideLayout(
  container: HTMLDivElement,
  surface: HTMLElement,
  columns: readonly SideColumnSnapshot[],
  elements: SideLayoutElements,
  connectors: EditorSideConnectorMode | undefined,
  setPositions: (positions: Record<string, EditorSidePosition>) => void,
  setBounds: (bounds: SideLayoutBounds) => void,
): () => void {
  const reservations = new EditorSideReservations(container);
  const context = { surface, container, elements, anchors: new Map<string, HTMLElement>() };
  let frame = 0;
  /**
   * Coalesces observer notifications and follow-up measurements after margin changes.
   *
   * @returns Leaves at most one pending frame for this Page occurrence.
   */
  const schedule = () => {
    frame ||= requestAnimationFrame(measure);
  };
  const resize = new ResizeObserver(schedule);
  const observed = new Set<Element>();
  /**
   * Recomputes positions and block reservations after DOM or size changes.
   *
   * @returns Updates temporary block margins and visible editor side positions.
   */
  function measure() {
    frame = 0;
    const layout = measureEditorSideLayout(columns, context, connectors);
    setBounds(layout.bounds);
    applyColumnLimits(layout.limits);
    const changed = reservations.apply(layout.measured, layout.positions);
    observeMeasuredElements(resize, observed, container, surface, layout.measured);
    setPositions(layout.positions);
    if (changed) {
      schedule();
    }
  }
  elements.schedule = schedule;
  const stopEvents = observeEditorSideEvents(surface, container, schedule);
  measure();
  return () => {
    delete elements.schedule;
    cancelAnimationFrame(frame);
    resize.disconnect();
    stopEvents();
    reservations.restore();
  };
}

/**
 * Schedules layout after page mutations, window resizing, or ancestor scrolling.
 *
 * @param surface - Mounted page whose subtree changes can move anchors.
 * @param container - Boundary containing the side cards to observe.
 * @param schedule - Callback coalescing layout work into an animation frame.
 * @returns Disposer removing the mutation observer and window listeners.
 */
function observeEditorSideEvents(
  surface: HTMLElement,
  container: HTMLElement,
  schedule: () => void,
): () => void {
  const mutation = new MutationObserver(schedule);
  mutation.observe(surface, { childList: true, characterData: true, subtree: true });
  const layer = container.lastElementChild;
  if (layer) {
    mutation.observe(layer, { childList: true, characterData: true, subtree: true });
  }
  window.addEventListener("resize", schedule);
  window.addEventListener("scroll", schedule, true);
  return () => {
    mutation.disconnect();
    window.removeEventListener("resize", schedule);
    window.removeEventListener("scroll", schedule, true);
  };
}

/**
 * Updates resize observation to follow the current mounted anchors and items.
 *
 * @param observer - Observer owned by the current page occurrence.
 * @param observed - Set of elements currently observed by that observer.
 * @param container - Side-layout boundary.
 * @param surface - Page surface containing the virtual tree.
 * @param measurements - Currently mounted anchor and side-item pairs.
 * @returns Updates the observer and the set to match the mounted elements.
 */
function observeMeasuredElements(
  observer: ResizeObserver,
  observed: Set<Element>,
  container: HTMLElement,
  surface: HTMLElement,
  measurements: readonly EditorSideMeasurement[],
): void {
  const next = new Set<Element>([container, surface]);
  const tree = surface.querySelector(`:scope > .${BLOCK_EDITOR_CLASSES.tree}`);
  if (tree) {
    next.add(tree);
  }
  for (const { anchor, row, item, connectorCards } of measurements) {
    next.add(anchor);
    next.add(row);
    next.add(item);
    for (const card of connectorCards) {
      next.add(card);
    }
  }
  for (const element of observed) {
    if (!next.has(element)) {
      observer.unobserve(element);
      observed.delete(element);
    }
  }
  for (const element of next) {
    if (!observed.has(element)) {
      observed.add(element);
      observer.observe(element);
    }
  }
}

/**
 * Applies viewport limits after finishing the shared geometry reads.
 *
 * @param limits - Local pixel constraints per wrapper, undefined for unbounded columns.
 * @returns Updates only changed CSS variables and preserves the host's configured width.
 */
function applyColumnLimits(limits: ReadonlyMap<HTMLElement, number | undefined>): void {
  const property = "--rivto-side-column-max-width";
  for (const [element, limit] of limits) {
    const value = limit === undefined ? "" : `${limit}px`;
    if (element.style.getPropertyValue(property) !== value) {
      element.style.setProperty(property, value);
    }
  }
}
