import { blockLayoutRegion } from "../../../presentation/components/block-layout/block-layout-regions";
import type { EditorSideConnectorMode } from "../../types";
import type { SideColumnSnapshot } from "../../side-layout-controller";
import { getEditorSideConnectorPath } from "../geometry/editor-side-connector";
import { getEditorSideTops } from "../geometry/editor-side-tops";
import type { EditorSideAnchor, EditorSideMeasurement, EditorSidePosition } from "../types";

/** Result of measuring one mounted side-content layer. */
type MeasuredEditorSideLayout = {
  /** Mounted anchor and component measurements. */
  readonly measured: readonly EditorSideMeasurement[];
  /** Positioned component offsets. */
  readonly positions: Record<string, EditorSidePosition>;
};

/** DOM and anchor cache borrowed by each measurement of a mounted occurrence. */
type EditorSideLayoutContext = {
  readonly surface: HTMLElement;
  readonly container: HTMLElement;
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
  const anchors = measureAnchors(columns, context);
  // Only inspect direct children of the layer, never nested panels or arbitrary host content.
  const layer = context.container.lastElementChild;
  const items = new Map<string, HTMLElement>();
  for (const item of layer?.children ?? []) {
    if (
      item instanceof context.container.ownerDocument.defaultView!.HTMLElement &&
      item.dataset.sideLayoutItemId
    ) {
      items.set(item.dataset.sideLayoutItemId, item);
    }
  }
  const measured: EditorSideMeasurement[] = [];
  const positions: Record<string, EditorSidePosition> = Object.create(null);
  for (const column of columns) {
    const { options } = column;
    const group: EditorSideMeasurement[] = [];
    for (const { id, blockAnchorId } of column.items) {
      const anchor = anchors.get(blockAnchorId);
      const item = items.get(id);
      if (anchor && item) {
        const itemBounds = item.getBoundingClientRect();
        const connectorCards = getConnectorCards(item, options.position, connectorMode);
        group.push({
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
    const tops = getEditorSideTops(group, options);
    for (const item of group) {
      measured.push(item);
      positions[item.id] = getEditorSidePosition(item, tops.get(item.id)!, connectorMode);
    }
  }
  return { measured, positions };
}

/**
 * Collects mounted block rows and complete visible subtrees once per shared anchor.
 *
 * @param columns - Ordered snapshots requested by this Page occurrence.
 * @param context - Mounted elements and anchor cache for this occurrence.
 * @param context.surface - Occurrence-scoped block lookup.
 * @param context.container - Owner of the items and origin for viewport-relative coordinates.
 * @param context.anchors - Cached anchor shells belonging to this occurrence.
 * @returns Measurements for anchors currently mounted in this occurrence.
 */
function measureAnchors(
  columns: readonly SideColumnSnapshot[],
  { surface, container, anchors }: EditorSideLayoutContext,
): Map<string, EditorSideAnchor> {
  const origin = container.getBoundingClientRect().top;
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
  placement: EditorSideMeasurement["options"]["position"],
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
 * Determines a mounted side's rendered width, available viewport width, and connector.
 *
 * The width limit follows the physical viewport edge beyond the anchored side,
 * accounting for scaling between viewport coordinates and local CSS pixels.
 * Only manual resize controls impose a minimum or a maximum preferred width.
 *
 * @param measured - Current anchor, item and selected connector card bounds.
 * @param itemTop - Computed top after resolving collisions within the item’s column.
 * @param connectorMode - Policy for joining the side to its anchor.
 * @returns Position and viewport width constraints used by the item and its handle.
 */
function getEditorSidePosition(
  measured: EditorSideMeasurement,
  itemTop: number,
  connectorMode: EditorSideConnectorMode,
): EditorSidePosition {
  const {
    options: { position: placement },
    top,
    bottom,
    rowBounds,
    item,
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
  const scale = (item.offsetWidth && itemBounds.width / item.offsetWidth) || 1;
  const viewportWidth =
    item.ownerDocument.defaultView?.innerWidth ?? item.ownerDocument.documentElement.clientWidth;
  let availableWidth = placement === "left" ? itemBounds.right : viewportWidth - itemBounds.left;
  if (placement === "center") {
    const center = itemBounds.left + itemBounds.width / 2;
    availableWidth = 2 * Math.min(center, viewportWidth - center);
  }
  return {
    top: itemTop,
    connector,
    width: itemBounds.width / scale,
    maximumWidth: Math.max(0, availableWidth / scale),
  };
}
