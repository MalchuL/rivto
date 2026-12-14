import { blockLayoutRegion } from "../../../presentation/components/block-layout/block-layout-regions";
import { clampEditorSideWidth } from "../../resize/editor-side-width-value";
import type { EditorSideConnectorMode, EditorSideLayoutOptions } from "../../types";
import { getEditorSideConnectorPath } from "../geometry/editor-side-connector";
import { getEditorSideTops } from "../geometry/editor-side-tops";
import type { EditorSideLayout, EditorSideMeasurement, EditorSidePosition } from "../types";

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
 * @param sides - Persisted layout descriptors in creation order.
 * @param context - Current occurrence and the layout state owned until disposal.
 * @param context.surface - Occurrence-scoped access to mounted anchors.
 * @param context.container - Positioning boundary holding the side components.
 * @param context.anchors - Cached mounted anchor shells for this page occurrence.
 * @param layout - Optional positioning rules for each side column.
 * @returns Mounted measurements and their collision-adjusted positions, used to reserve block spacing.
 */
export function measureEditorSideLayout(
  sides: readonly EditorSideLayout[],
  context: EditorSideLayoutContext,
  layout: EditorSideLayoutOptions | undefined,
): MeasuredEditorSideLayout {
  const connectorMode = layout?.connectors ?? "first";
  const measured = measureEditorSides(sides, context, connectorMode);
  const positions: Record<string, EditorSidePosition> = Object.create(null);
  const tops = getEditorSideTops(measured, layout);
  for (const item of measured) {
    positions[item.id] = getEditorSidePosition(item, tops.get(item.id)!, connectorMode);
  }
  return { measured, positions };
}

/**
 * Collects mounted block rows and their side components in visual order.
 *
 * @param sides - Persisted records in stable order.
 * @param context - Mounted elements and anchor cache for this occurrence.
 * @param context.surface - Occurrence-scoped block lookup.
 * @param context.container - Owner of the side items and origin for viewport-relative coordinates.
 * @param context.anchors - Cached anchor shells belonging to this occurrence.
 * @param connectorMode - Cards whose geometry the selected connector layout needs.
 * @returns Measurements for anchors currently mounted in this occurrence.
 */
function measureEditorSides(
  sides: readonly EditorSideLayout[],
  { surface, container, anchors }: EditorSideLayoutContext,
  connectorMode: EditorSideConnectorMode,
): EditorSideMeasurement[] {
  const origin = container.getBoundingClientRect().top;
  resolveEditorSideAnchors(sides, surface, anchors);
  // The side layer is the last direct child; avoid scanning the editor tree on each edit.
  const layer = container.lastElementChild;
  const items = new Map<string | undefined, HTMLElement>();
  for (const item of layer?.children ?? []) {
    if (item instanceof container.ownerDocument.defaultView!.HTMLElement) {
      items.set(item.dataset.sideBlockId, item);
    }
  }
  return sides
    .flatMap((side) => {
      const anchor = anchors.get(side.blockAnchorId);
      const row = anchor && blockLayoutRegion(anchor, "row");
      const item = items.get(side.id);
      if (!anchor || !row || !item) {
        return [];
      }
      const rowBounds = row.getBoundingClientRect();
      const block = side.spacing === "reserve" ? anchor.getBoundingClientRect() : undefined;
      const reservation = block && { top: block.top - origin, bottom: block.bottom - origin };
      // Place and sort full-width reservations after all visible descendant rows.
      const below = side.placement === "full" ? reservation?.bottom : undefined;
      const itemBounds = item.getBoundingClientRect();
      const connectorCards = getConnectorCards(item, side.placement, connectorMode);
      return [
        {
          ...side,
          anchor,
          reservation,
          row,
          item,
          top: below ?? rowBounds.top - origin,
          bottom: below ?? rowBounds.bottom - origin,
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
  const missing = new Set(sides.map((side) => side.blockAnchorId));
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
  const maximumWidth = clampEditorSideWidth(availableWidth);
  return {
    top: itemTop,
    connector,
    width: itemBounds.width / scale,
    maximumWidth,
  };
}
