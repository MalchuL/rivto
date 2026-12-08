import { useLayoutEffect, useState } from "react";
import { BLOCK_EDITOR_CLASSES } from "../../presentation/block-editor-classes";
import { blockLayoutRegion } from "../../presentation/components/block-layout/block-layout-regions";
import type { EditorSide } from "../types";
import {
  getEditorSideConnectorPath,
  getEditorSideTops,
  type EditorSideColumnOptions,
  type EditorSideConnectorMode,
  type EditorSideLayoutOptions,
} from "./geometry";
import {
  captureInlineStyle,
  restoreInlineStyle,
  setGeneratedCssPixels,
  type TrackedInlineStyle,
} from "./editor-side-inline-style";
import { MAX_EDITOR_SIDE_WIDTH, MIN_EDITOR_SIDE_WIDTH } from "../resize/editor-side-width-value";

/** Absolute position of a mounted editor side in its editor occurrence. */
export interface EditorSidePosition {
  /** Top offset from the editor boundary in CSS pixels. */
  readonly top: number;
  /** Connector path in coordinates relative to the side item, when a handle is mounted. */
  readonly connector?: string;
  /** Current rendered item width in local CSS pixels. */
  readonly width: number;
  /** Available viewport width beyond the item's pinned page-facing edge. */
  readonly maximumWidth: number;
}

/** Fields that affect the placement of one editor side component. */
export type EditorSideLayout = Pick<EditorSide, "id" | "anchorId" | "spacing" | "placement"> & {
  /** Host alignment for this renderer type, or undefined to use the column default. */
  readonly alignment?: EditorSideColumnOptions["alignment"];
  /** Host collision layers, or undefined for the shared default layer. */
  readonly layers?: readonly string[];
  /** Type-specific horizontal offset tracked because it changes connector geometry. */
  readonly offset?: number;
};

/** Measured geometry for one visible editor side layout descriptor. */
interface EditorSideMeasurement extends EditorSideLayout {
  /** Anchor's own row, excluding its descendants. */
  readonly row: HTMLElement;
  /** Side component whose height is measured. */
  readonly item: HTMLElement;
  /** Anchor row's top relative to the boundary, in CSS pixels. */
  readonly top: number;
  /** Anchor row's bottom relative to the boundary, in CSS pixels. */
  readonly bottom: number;
  /** Side component's height in CSS pixels. */
  readonly height: number;
  /** Anchor row bounds from the current layout pass. */
  readonly rowBounds: DOMRect;
  /** Side component bounds from the current layout pass. */
  readonly itemBounds: DOMRect;
  /** Cards whose size can affect the selected connector mode. */
  readonly connectorCards: readonly HTMLElement[];
}

/** Original inline margin retained while the side layout owns extra space. */
interface OriginalMargin extends TrackedInlineStyle {
  /** Computed margin before the layout added reserved space, in CSS pixels. */
  readonly computed: number;
}

/** Original row margins indexed by the edge where side cards reserve space. */
type EditorSideMargins = Record<"margin-top" | "margin-bottom", Map<HTMLElement, OriginalMargin>>;

/**
 * Measures mounted anchors and keeps side components aligned as the page changes.
 *
 * Reserved space is applied to the owning row and restored on cleanup. Missing or
 * virtualized anchors leave their side content hidden until their occurrence mounts.
 *
 * @param boundary - Occurrence-local positioning container, or null before mount.
 * @param root - Current page surface, or null before attachment.
 * @param sides - Side records in stable creation order.
 * @param layout - Optional positioning rules for each side column.
 * @returns Current positions keyed by side identity, omitting unmounted anchors.
 * The hook releases its observers and restores temporary row margins on cleanup.
 */
export function useEditorSideLayout(
  boundary: HTMLDivElement | null,
  root: HTMLElement | null,
  sides: readonly EditorSideLayout[],
  layout: EditorSideLayoutOptions | undefined,
): Record<string, EditorSidePosition> {
  const [positions, setPositions] = useState<Record<string, EditorSidePosition>>(() =>
    Object.create(null),
  );
  useLayoutEffect(() => {
    if (!boundary || !root || !sides.length) {
      setPositions(Object.create(null));
      return;
    }
    return observeEditorSideLayout(boundary, root, sides, layout, setPositions);
  }, [boundary, root, sides, layout]);
  return positions;
}

/**
 * Observes one mounted page and releases its temporary layout changes on disposal.
 *
 * @param container - Positioning boundary owned by this view.
 * @param surface - Mounted page surface whose rows serve as anchors.
 * @param sides - Current editor side layout descriptors.
 * @param layout - Optional positioning rules for each side column.
 * @param setPositions - Publishes current mounted positions.
 * @returns Disposer for observers, event listeners, and temporary row margins.
 */
function observeEditorSideLayout(
  container: HTMLDivElement,
  surface: HTMLElement,
  sides: readonly EditorSideLayout[],
  layout: EditorSideLayoutOptions | undefined,
  setPositions: (positions: Record<string, EditorSidePosition>) => void,
): () => void {
  const margins: EditorSideMargins = { "margin-top": new Map(), "margin-bottom": new Map() };
  const originalMinHeight = captureInlineStyle(container.style, "min-height");
  const anchors = new Map<string, HTMLElement>();
  const context = { surface, container, margins, originalMinHeight, anchors };
  let frame = 0;
  let lastPositions: Record<string, EditorSidePosition> | undefined;
  const schedule = () => {
    frame ||= requestAnimationFrame(measure);
  };
  const resize = new ResizeObserver(schedule);
  const observed = new Set<Element>();
  /**
   * Recomputes positions and row reservations after DOM or size changes.
   *
   * @returns Updates temporary row margins and visible editor side positions.
   */
  function measure() {
    frame = 0;
    const { measured, positions: next, changed } = measureEditorSideLayout(sides, context, layout);
    observeMeasuredElements(resize, observed, container, surface, measured);
    if (!lastPositions || !samePositions(lastPositions, next)) {
      lastPositions = next;
      setPositions(next);
    }
    if (changed) {
      schedule();
    }
  }
  const stopEvents = observeEditorSideEvents(surface, container, schedule);
  measure();
  return () => {
    cancelAnimationFrame(frame);
    resize.disconnect();
    stopEvents();
    restoreEditorSideMargins(margins);
    restoreInlineStyle(container.style, "min-height", originalMinHeight);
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
 * Restores the inline row margins saved by a Page occurrence.
 *
 * @param margins - Original margins for rows touched by this occurrence.
 * @returns Restores each row's previous inline value and priority.
 */
function restoreEditorSideMargins(margins: EditorSideMargins): void {
  for (const property of ["margin-top", "margin-bottom"] as const) {
    for (const [row, original] of margins[property]) {
      restoreInlineStyle(row.style, property, original);
    }
  }
}

/** Result of measuring one mounted side-content layer. */
interface MeasuredEditorSideLayout {
  /** Mounted anchor and component measurements. */
  readonly measured: readonly EditorSideMeasurement[];
  /** Positioned component offsets. */
  readonly positions: Record<string, EditorSidePosition>;
  /** Whether updated row spacing requires another measurement. */
  readonly changed: boolean;
}

/** DOM and authored styles borrowed by each measurement of a mounted occurrence. */
interface EditorSideLayoutContext {
  readonly surface: HTMLElement;
  readonly container: HTMLElement;
  readonly margins: EditorSideMargins;
  readonly originalMinHeight: TrackedInlineStyle;
  readonly anchors: Map<string, HTMLElement>;
}

/**
 * Measures editor sides, applies row reservations, and retains room for overflow.
 *
 * @param sides - Persisted layout descriptors in creation order.
 * @param context - Current occurrence and the layout state owned until disposal.
 * @param context.surface - Occurrence-scoped access to mounted anchors.
 * @param context.container - Positioning boundary holding the side components.
 * @param context.margins - Original row margins retained for later restoration.
 * @param context.originalMinHeight - Boundary's inline minimum height before attachment.
 * @param context.anchors - Cached mounted anchor shells for this page occurrence.
 * @param layout - Optional positioning rules for each side column.
 * @returns Measurements and positions with a flag indicating changed row spacing.
 */
function measureEditorSideLayout(
  sides: readonly EditorSideLayout[],
  { surface, container, margins, originalMinHeight, anchors }: EditorSideLayoutContext,
  layout: EditorSideLayoutOptions | undefined,
): MeasuredEditorSideLayout {
  const connectorMode = layout?.connectors ?? "first";
  const measured = measureEditorSides(
    sides,
    surface,
    container,
    container.getBoundingClientRect().top,
    anchors,
    connectorMode,
  );
  const { positions, changed, bottom } = positionEditorSides(
    measured,
    margins,
    layout,
    connectorMode,
  );
  if (bottom > 0) {
    setGeneratedCssPixels(container.style, "min-height", bottom, originalMinHeight);
  } else {
    restoreInlineStyle(container.style, "min-height", originalMinHeight);
  }
  return { measured, positions, changed };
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
  for (const { row, item, connectorCards } of measurements) {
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
 * Collects mounted block rows and their side components in visual order.
 *
 * @param sides - Persisted records in stable order.
 * @param surface - Occurrence-scoped block lookup.
 * @param boundary - Owner of the side component elements.
 * @param origin - Boundary top in viewport pixels.
 * @param anchors - Cached anchor shells belonging to this occurrence.
 * @param connectorMode - Cards whose geometry the selected connector layout needs.
 * @returns Measurements for anchors currently mounted in this occurrence.
 */
function measureEditorSides(
  sides: readonly EditorSideLayout[],
  surface: HTMLElement,
  boundary: HTMLElement,
  origin: number,
  anchors: Map<string, HTMLElement>,
  connectorMode: EditorSideConnectorMode,
): EditorSideMeasurement[] {
  resolveEditorSideAnchors(sides, surface, anchors);
  // The side layer is the last direct child; avoid scanning the editor tree on each edit.
  const layer = boundary.lastElementChild;
  const items = new Map<string | undefined, HTMLElement>();
  for (const item of layer?.children ?? []) {
    if (item instanceof boundary.ownerDocument.defaultView!.HTMLElement) {
      items.set(item.dataset.sideBlockId, item);
    }
  }
  return sides
    .flatMap((side) => {
      const anchor = anchors.get(side.anchorId);
      const row = anchor && blockLayoutRegion(anchor, "row");
      const item = items.get(side.id);
      if (!row || !item) {
        return [];
      }
      const rowBounds = row.getBoundingClientRect();
      const itemBounds = item.getBoundingClientRect();
      const connectorCards = getConnectorCards(item, side.placement, connectorMode);
      return [
        {
          ...side,
          row,
          item,
          top: rowBounds.top - origin,
          bottom: rowBounds.bottom - origin,
          height: itemBounds.height,
          rowBounds,
          itemBounds,
          connectorCards,
        },
      ];
    })
    .sort((left, right) => left.top - right.top);
}

/**
 * Selects only the mounted cards whose geometry can affect the connector path.
 *
 * @param item - Side item owning the renderer's cards.
 * @param placement - Physical side or full-width placement.
 * @param mode - Connector layout selected by the extension.
 * @returns Cards to measure and resize-observe in rendered order.
 */
function getConnectorCards(
  item: HTMLElement,
  placement: EditorSideLayout["placement"],
  mode: EditorSideConnectorMode,
): HTMLElement[] {
  if (placement === "full" || mode === "none") {
    return [];
  }
  if (mode === "first") {
    const first = item.querySelector<HTMLElement>("[data-side-block-card]");
    return first ? [first] : [];
  }
  return [...item.querySelectorAll<HTMLElement>("[data-side-block-card]")];
}

/**
 * Reuses mounted anchors and locates any missing or replaced block shells.
 *
 * @param sides - Editor side layouts whose anchors are needed.
 * @param surface - Occurrence-scoped access to mounted block shells.
 * @param anchors - Occurrence-local cache updated with current shells.
 * @returns Updates the cache without retaining detached or foreign-panel elements.
 */
function resolveEditorSideAnchors(
  sides: readonly EditorSideLayout[],
  surface: HTMLElement,
  anchors: Map<string, HTMLElement>,
): void {
  const missing = new Set(sides.map((side) => side.anchorId));
  for (const [id, anchor] of anchors) {
    if (
      anchor.dataset.blockId === id &&
      surface.contains(anchor) &&
      anchor.closest("[data-rivto-block-editor]") === surface
    ) {
      missing.delete(id);
    } else {
      anchors.delete(id);
    }
  }
  if (!missing.size) {
    return;
  }
  const singleId = missing.values().next().value;
  const selector =
    missing.size === 1 && singleId !== undefined
      ? `[data-block-id="${CSS.escape(singleId)}"]`
      : "[data-block-id]";
  for (const anchor of surface.querySelectorAll<HTMLElement>(selector)) {
    const id = anchor.dataset.blockId;
    if (id && missing.has(id) && anchor.closest("[data-rivto-block-editor]") === surface) {
      anchors.set(id, anchor);
      missing.delete(id);
      if (!missing.size) {
        break;
      }
    }
  }
}

/**
 * Places side components without overlap and reserves row space when requested.
 *
 * @param measurements - Mounted editor sides in visual anchor order.
 * @param margins - Original row margins retained until cleanup.
 * @param layout - Optional positioning rules for each side column.
 * @param connectorMode - Resolved connector layout for every side item.
 * @returns Absolute offsets, occupied bottom edge, and whether a row margin changed.
 */
function positionEditorSides(
  measurements: readonly EditorSideMeasurement[],
  margins: EditorSideMargins,
  layout: EditorSideLayoutOptions | undefined,
  connectorMode: EditorSideConnectorMode,
): { positions: Record<string, EditorSidePosition>; changed: boolean; bottom: number } {
  const positions: Record<string, EditorSidePosition> = Object.create(null);
  const requiredTop = new Map<HTMLElement, number>();
  const requiredBottom = new Map<HTMLElement, number>();
  const mountedRows = new Set(measurements.map(({ row }) => row));
  let reservedBottom = 0;
  const tops = getEditorSideTops(measurements, layout);
  for (const measured of measurements) {
    const { id, spacing, row, top, bottom, height } = measured;
    const itemTop = tops.get(id)!;
    const itemBottom = itemTop + height;
    positions[id] = getEditorSidePosition(measured, itemTop, connectorMode);
    if (spacing === "reserve") {
      // Cards on the same row share the space beyond each edge.
      requiredTop.set(row, Math.max(requiredTop.get(row) ?? 0, top - itemTop));
      requiredBottom.set(row, Math.max(requiredBottom.get(row) ?? 0, itemBottom - bottom));
      reservedBottom = Math.max(reservedBottom, itemBottom);
    }
  }
  const topChanged = applyEditorSideMargins(
    "margin-top",
    requiredTop,
    margins["margin-top"],
    mountedRows,
  );
  const bottomChanged = applyEditorSideMargins(
    "margin-bottom",
    requiredBottom,
    margins["margin-bottom"],
    mountedRows,
  );
  return { positions, changed: topChanged || bottomChanged, bottom: reservedBottom };
}

/**
 * Determines a mounted side's rendered width, reachable resize limit, and connector.
 *
 * The width limit follows the physical viewport edge beyond the anchored side,
 * accounting for scaling between viewport coordinates and local CSS pixels.
 *
 * @param measured - Current anchor, item and selected connector card bounds.
 * @param itemTop - Computed top after resolving collisions in the side's layers.
 * @param connectorMode - Policy for joining the side to its anchor.
 * @returns Position and viewport width constraints used by the item and its handle.
 */
function getEditorSidePosition(
  measured: EditorSideMeasurement,
  itemTop: number,
  connectorMode: EditorSideConnectorMode,
): EditorSidePosition {
  const { placement, top, bottom, rowBounds, item, itemBounds, connectorCards } = measured;
  const connector =
    placement === "full"
      ? undefined
      : getEditorSideConnectorPath({
          anchor: rowBounds,
          anchorY: (top + bottom) / 2 - itemTop,
          cards: connectorCards.map((card) => card.getBoundingClientRect()),
          item: itemBounds,
          mode: connectorMode,
          placement,
        });
  const scale = (item.offsetWidth && itemBounds.width / item.offsetWidth) || 1;
  const viewportWidth =
    item.ownerDocument.defaultView?.innerWidth ?? item.ownerDocument.documentElement.clientWidth;
  const availableWidth =
    placement === "left" ? itemBounds.right / scale : (viewportWidth - itemBounds.left) / scale;
  const maximumWidth = Math.max(
    MIN_EDITOR_SIDE_WIDTH,
    Math.min(MAX_EDITOR_SIDE_WIDTH, availableWidth),
  );
  return {
    top: itemTop,
    connector,
    width: itemBounds.width / scale,
    maximumWidth,
  };
}

/**
 * Applies reserved space while retaining and restoring each row's original margin.
 *
 * @param property - CSS margin property for the edge being reserved.
 * @param required - Extra margin needed for each reserved side item.
 * @param margins - Original row margins retained by the active layout.
 * @param mountedRows - Rows whose side items remain mounted.
 * @returns Whether any inline row margin changed.
 */
function applyEditorSideMargins(
  property: keyof EditorSideMargins,
  required: Map<HTMLElement, number>,
  margins: Map<HTMLElement, OriginalMargin>,
  mountedRows: Set<HTMLElement>,
): boolean {
  let changed = false;
  for (const row of new Set([...margins.keys(), ...required.keys()])) {
    let original = margins.get(row);
    if (!original) {
      original = {
        ...captureInlineStyle(row.style, property),
        computed: parseFloat(getComputedStyle(row).getPropertyValue(property)) || 0,
      };
      margins.set(row, original);
    }
    const margin = required.get(row) ?? 0;
    if (margin > 0) {
      const value = original.computed + margin;
      if (setGeneratedCssPixels(row.style, property, value, original)) {
        changed = true;
      }
    } else if (restoreInlineStyle(row.style, property, original)) {
      changed = true;
    }
    if (!mountedRows.has(row)) {
      margins.delete(row);
    }
  }
  return changed;
}

/**
 * Compares offsets to avoid rendering again after an unchanged measurement.
 *
 * @param left - Previously published positions.
 * @param right - Newly measured positions.
 * @returns Whether every ID has the same geometry and connector path.
 */
function samePositions(
  left: Record<string, EditorSidePosition>,
  right: Record<string, EditorSidePosition>,
): boolean {
  const keys = Object.keys(left);
  return (
    keys.length === Object.keys(right).length &&
    keys.every(
      (id) =>
        left[id]?.top === right[id]?.top &&
        left[id]?.connector === right[id]?.connector &&
        left[id]?.width === right[id]?.width &&
        left[id]?.maximumWidth === right[id]?.maximumWidth,
    )
  );
}
