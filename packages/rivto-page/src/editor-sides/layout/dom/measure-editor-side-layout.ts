/** Read mounted Page geometry before the observer writes reservations and width limits. */
import { blockLayoutRegion } from "../../../presentation/components/block-layout/block-layout-regions";
import type { EditorSideConnectorMode } from "../../types";
import type { SideColumnSnapshot } from "../../columns/side-column";
import { getEditorSideConnectorPath } from "../geometry/editor-side-connector";
import { getEditorSideTops } from "../geometry/editor-side-tops";
import type {
  SideLayoutBounds,
  SideLayoutElements,
  EditorSideAnchor,
  EditorSideMeasurement,
  EditorSidePosition,
} from "../types";

/** Result of measuring one mounted side-content layer. */
type MeasuredEditorSideLayout = {
  /** Bounds read before reservations mutate the DOM. */
  readonly bounds: SideLayoutBounds;
  /** Available local CSS width per column. Centered columns have no viewport limit. */
  readonly limits: Map<HTMLElement, number | undefined>;
  /** Mounted anchor and component measurements. */
  readonly measured: readonly EditorSideMeasurement[];
  /** Positioned component offsets. */
  readonly positions: Record<string, EditorSidePosition>;
};

/** DOM and anchor cache borrowed by each measurement of a mounted occurrence. */
type EditorSideLayoutContext = {
  readonly surface: HTMLElement;
  readonly container: HTMLElement;
  readonly elements: SideLayoutElements;
  readonly anchors: Map<string, HTMLElement>;
};

/**
 * Measures editor sides and positions their components and connectors within one occurrence.
 *
 * Every anchor and item is read before block reservations and overflow sizing can
 * change their bounds. The caller retains the anchor cache across layout passes.
 *
 * @param columns - Column snapshots with group members retained in explicit list order.
 * @param context - Current occurrence and the layout state owned until disposal.
 * @param context.surface - Occurrence-scoped access to mounted anchors.
 * @param context.elements - Mounted columns and item frames independent of host wrapper structure.
 * @param context.container - Positioning boundary holding the side components.
 * @param context.anchors - Cached mounted anchor shells for this page occurrence.
 * @param connectorMode - Connector selection shared by outer columns, defaulting to the first card.
 * @returns Mounted measurements and their collision-adjusted positions, used to reserve block spacing.
 */
export function measureEditorSideLayout(
  columns: readonly SideColumnSnapshot[],
  context: EditorSideLayoutContext,
  connectorMode: EditorSideConnectorMode = "first",
): MeasuredEditorSideLayout {
  const bounds = {
    editorRect: context.surface.getBoundingClientRect(),
    containerRect: context.container.getBoundingClientRect(),
  };
  const limits = new Map<HTMLElement, number | undefined>();
  const anchors = measureAnchors(columns, context, bounds.containerRect.top);
  const measured: EditorSideMeasurement[] = [];
  const positions: Record<string, EditorSidePosition> = Object.create(null);
  for (const column of columns) {
    const mounted = context.elements.columns.get(column.options.id);
    if (!mounted) {
      continue;
    }
    const { options, element } = mounted;
    const box = element.getBoundingClientRect();
    const placement = columnPlacement(element, box, bounds.containerRect);
    limits.set(element, columnWidthLimit(element, box, placement));
    const columnItems: EditorSideMeasurement[] = [];
    for (const { id, blockAnchorId } of column.items) {
      const anchor = anchors.get(blockAnchorId);
      const item = context.elements.frames.get(id);
      if (anchor && item) {
        const itemBounds = item.getBoundingClientRect();
        const connectorCards = getConnectorCards(item, placement, connectorMode);
        columnItems.push({
          ...anchor,
          id,
          blockAnchorId,
          options,
          item,
          itemBounds,
          height: itemBounds.height,
          connectorCards,
        });
      }
    }
    const tops = getEditorSideTops(columnItems, options);
    for (const item of columnItems) {
      measured.push(item);
      const top = tops.get(item.id)!;
      positions[item.id] = getEditorSidePosition(item, top, connectorMode, placement);
    }
  }
  return { measured, positions, bounds, limits };
}

/**
 * Resolves the connector edge from the rendered column, including custom CSS.
 *
 * A responsive host can flatten a column with display: contents. In that case
 * preserve the helper's physical edge for addressing its stacked cards.
 *
 * @param element - Mounted column wrapper.
 * @param box - Current column bounds, read once per measurement pass.
 * @param boundary - Page positioning boundary in viewport coordinates.
 * @returns The outer edge, or center for columns overlapping the Page.
 */
function columnPlacement(
  element: HTMLElement,
  box: DOMRectReadOnly,
  boundary: DOMRectReadOnly,
): EditorSidePosition["placement"] {
  if ((!box.width && !box.height) || !boundary.width) {
    if (element.style.right === "100%") {
      return "left";
    }
    return element.style.left === "100%" ? "right" : "center";
  }
  if (box.right <= boundary.left + 0.5) {
    return "left";
  }
  return box.left >= boundary.right - 0.5 ? "right" : "center";
}

/**
 * Limits the column itself so a wide wrapper cannot extend the document scroll area.
 *
 * The width limit follows the physical viewport edge beyond the anchored side,
 * accounting for scaling between viewport coordinates and local CSS pixels.
 *
 * @param element - Positioned column in its owner document.
 * @param box - Column border box in viewport coordinates.
 * @param placement - Physical edge derived from the current layout.
 * @returns Available CSS pixels, or undefined for center and flattened columns.
 */
function columnWidthLimit(
  element: HTMLElement,
  box: DOMRectReadOnly,
  placement: EditorSidePosition["placement"],
): number | undefined {
  if (placement === "center" || (!box.width && !box.height)) {
    return undefined;
  }
  const scale = (element.offsetWidth && box.width / element.offsetWidth) || 1;
  const viewportWidth =
    element.ownerDocument.defaultView?.innerWidth ??
    element.ownerDocument.documentElement.clientWidth;
  const available = placement === "left" ? box.right : viewportWidth - box.left;
  return Math.max(0, available / scale);
}

/**
 * Collects mounted block rows and complete visible subtrees once per shared anchor.
 *
 * @param columns - Ordered snapshots requested by this Page occurrence.
 * @param context - Mounted elements and anchor cache for this occurrence.
 * @param context.surface - Occurrence-scoped block lookup.
 * @param context.anchors - Cached anchor shells belonging to this occurrence.
 * @param origin - Viewport top of the positioning boundary that owns the items, used as the origin for offsets in CSS pixels.
 * @returns Measurements for anchors currently mounted in this occurrence.
 */
function measureAnchors(
  columns: readonly SideColumnSnapshot[],
  { surface, anchors }: Pick<EditorSideLayoutContext, "surface" | "anchors">,
  origin: number,
): Map<string, EditorSideAnchor> {
  const missing = new Set(
    columns.flatMap(({ items }) => items.map(({ blockAnchorId }) => blockAnchorId)),
  );
  resolveEditorSideAnchors(missing, surface, anchors);
  const measured = new Map<string, EditorSideAnchor>();
  for (const [id, anchor] of anchors) {
    const row = blockLayoutRegion(anchor, "row");
    if (row) {
      const rowBounds = row.getBoundingClientRect();
      const block = anchor.getBoundingClientRect();
      measured.set(id, {
        anchor,
        row,
        rowBounds,
        top: rowBounds.top - origin,
        bottom: rowBounds.bottom - origin,
        blockTop: block.top - origin,
        blockBottom: block.bottom - origin,
      });
    }
  }
  return measured;
}

/**
 * Selects only the mounted cards whose geometry can affect the connector path.
 *
 * @param item - Side item owning the renderer's cards.
 * @param placement - Physical side or centered placement.
 * @param mode - Connector layout selected by the extension.
 * @returns Cards to measure and resize-observe in rendered order.
 */
function getConnectorCards(
  item: HTMLElement,
  placement: EditorSidePosition["placement"],
  mode: EditorSideConnectorMode,
): HTMLElement[] {
  if (placement === "center" || mode === "none") {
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
 * @param missing - Requested anchor IDs, removed in place as their shells are located.
 * @param surface - Occurrence-scoped access to mounted block shells.
 * @param anchors - Occurrence-local cache updated with current shells.
 * @returns Updates the cache without retaining detached or foreign-panel elements.
 */
function resolveEditorSideAnchors(
  missing: Set<string>,
  surface: HTMLElement,
  anchors: Map<string, HTMLElement>,
): void {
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
 * Determines the mounted item's vertical position and connector in the column.
 *
 * @param measured - Current anchor, item and selected connector card bounds.
 * @param itemTop - Computed top after resolving collisions within the item’s column.
 * @param connectorMode - Policy for joining the side to its anchor.
 * @param placement - Physical side occupied by the mounted column.
 * @returns Position and placement attributes of this mounted frame.
 */
function getEditorSidePosition(
  measured: EditorSideMeasurement,
  itemTop: number,
  connectorMode: EditorSideConnectorMode,
  placement: EditorSidePosition["placement"],
): EditorSidePosition {
  const {
    options: { spacing },
    top,
    bottom,
    rowBounds,
    itemBounds,
    connectorCards,
  } = measured;
  const connector =
    placement === "center"
      ? undefined
      : getEditorSideConnectorPath({
          anchor: rowBounds,
          anchorY: (top + bottom) / 2 - itemTop,
          cards: connectorCards.map((card) => card.getBoundingClientRect()),
          item: itemBounds,
          mode: connectorMode,
          placement,
        });
  return {
    top: itemTop,
    placement,
    spacing,
    connector,
  };
}
