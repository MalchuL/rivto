/** Read Page geometry once per anchor before any inline styles change. */
import type { SideColumnSnapshot } from "../../types";
import { calculateSideItemPositions } from "../geometry/calculate-side-item-positions";
import type {
  MeasuredSideItem,
  MountedBlockAnchor,
  PositionedSideItem,
  SideLayoutContext,
} from "./types";

/**
 * Finds the block that a side item follows and measures its own row and the
 * outer box that includes its visible children. Subtracting the container's
 * top puts both measurements in the same coordinates as the side items.
 *
 * @param context - Borrowed Page registry and positioning elements.
 * @param blockAnchorId - Stable document block ID shared by all columns.
 * @param containerTop - Viewport top of the positioning container in CSS pixels.
 * @returns Container-relative bounds, or undefined for a missing shell or row.
 */
function measureBlockAnchor(
  context: SideLayoutContext,
  blockAnchorId: string,
  containerTop: number,
): MountedBlockAnchor | undefined {
  const blockShell = context.blockRegions.get(blockAnchorId, "shell", context.editorSurface);
  const blockRow = blockShell && context.blockRegions.get(blockAnchorId, "row", blockShell);
  if (!blockShell || !blockRow) {
    return undefined;
  }
  const blockBounds = blockShell.getBoundingClientRect();
  const rowBounds = blockRow.getBoundingClientRect();
  return {
    id: blockAnchorId,
    blockShell,
    blockRow,
    rowTop: rowBounds.top - containerTop,
    rowBottom: rowBounds.bottom - containerTop,
    blockTop: blockBounds.top - containerTop,
    blockBottom: blockBounds.bottom - containerTop,
  };
}

/**
 * Measures the rendered side items and calculates where each should appear
 * beside its block. Each column uses its own settings. The function reads
 * the DOM without changing any element's position or margins.
 *
 * Items beside the same paragraph share one measurement of that paragraph,
 * even across columns. A missing row is also looked up only once per call.
 * The next call checks again so a block that reappears after scrolling or
 * expanding its parent gets fresh measurements under the same ID.
 *
 * @param sideColumnSnapshots - Ordered items from the current side layout snapshot.
 * @param context - Live column rules, side item elements and registered regions for this Page.
 * @returns Mounted items with ideal and final tops in CSS pixels relative to the container.
 * Missing columns, side item elements and anchors have no position in this pass.
 */
export function measureSideColumnLayout(
  sideColumnSnapshots: readonly SideColumnSnapshot[],
  context: SideLayoutContext,
): readonly PositionedSideItem[] {
  const containerTop = context.layoutContainer.getBoundingClientRect().top;
  const anchorsByBlockId = new Map<string, MountedBlockAnchor | undefined>();
  const positionedItems: PositionedSideItem[] = [];
  for (const columnSnapshot of sideColumnSnapshots) {
    const columnLayout = context.sideColumnLayouts.get(columnSnapshot.id);
    if (!columnLayout) {
      continue;
    }
    const measuredItems: MeasuredSideItem[] = [];
    for (const { id: sideItemId, blockAnchorId } of columnSnapshot.items) {
      const sideItemElement = context.sideItemElements.get(sideItemId);
      if (!sideItemElement) {
        continue;
      }
      if (!anchorsByBlockId.has(blockAnchorId)) {
        anchorsByBlockId.set(
          blockAnchorId,
          measureBlockAnchor(context, blockAnchorId, containerTop),
        );
      }
      const anchor = anchorsByBlockId.get(blockAnchorId);
      if (anchor) {
        const height = sideItemElement.getBoundingClientRect().height;
        measuredItems.push({ id: sideItemId, anchor, height, sideItemElement });
      }
    }
    const positionsByItemId = calculateSideItemPositions(measuredItems, columnLayout);
    for (const item of measuredItems) {
      // A host can stack cards below the page on narrow screens. Static items
      // already occupy space there and must not also expand their anchor rows.
      const reserveSpace =
        columnLayout.spacing === "reserve" &&
        getComputedStyle(item.sideItemElement).position !== "static";
      positionedItems.push({ ...item, ...positionsByItemId.get(item.id)!, reserveSpace });
    }
  }
  return positionedItems;
}
