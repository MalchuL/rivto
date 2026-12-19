/** Read Page geometry once per anchor before any inline styles change. */
import type { SideColumnSnapshot } from "../../columns";
import { calculateSideItemPositions } from "../geometry";
import type { MeasuredSideItem, MountedBlockAnchor, PositionedSideItem } from "./internal-types";
import type { SideLayoutContext } from "./types";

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
  const layoutContainerViewportTop = context.layoutContainer.getBoundingClientRect().top;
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
          measureBlockAnchor(context, blockAnchorId, layoutContainerViewportTop),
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

/**
 * Finds the block that a side item follows and measures its own row and the
 * outer box that includes its visible children.
 *
 * The browser measures both boxes from the top of the viewport. Side items
 * use the top of the layout container as zero, so we subtract the container's
 * top from each edge. For example, if the row starts at 150px and the
 * container at 100px, a note aligned with the row starts 50px down inside
 * the container. Scrolling both boxes together leaves that offset unchanged.
 *
 * @param context - Borrowed Page registry and positioning elements.
 * @param blockAnchorId - Stable document block ID shared by all columns.
 * @param layoutContainerViewportTop - Y coordinate of the layout container's
 * top edge in CSS pixels from the top of the browser viewport. The caller
 * measures it once per layout pass and passes it to every block so we avoid
 * reading the same container bounds from the DOM for each block.
 * @returns Container-relative bounds, or undefined for a missing shell or row.
 */
function measureBlockAnchor(
  context: SideLayoutContext,
  blockAnchorId: string,
  layoutContainerViewportTop: number,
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
    rowTop: rowBounds.top - layoutContainerViewportTop,
    rowBottom: rowBounds.bottom - layoutContainerViewportTop,
    blockTop: blockBounds.top - layoutContainerViewportTop,
    blockBottom: blockBounds.bottom - layoutContainerViewportTop,
  };
}
