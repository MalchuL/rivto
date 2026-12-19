/**
 * Public operations for extensions contributing temporary content to a Page column
 * and side items shared by the mounted column, its snapshots and host renderers.
 * Page-local side content is attached to block identities independently of DOM placement.
 */
import type { ReactNode } from "react";

/**
 * A side column groups temporary side items by the document blocks they follow.
 *
 * Extensions borrow these operations to insert, remove or clear side
 * items. Only the owning controller detaches a column. Its snapshot exposes
 * the ordered `SideItem` objects to the column renderer.
 */
export interface SideColumn {
  /** Stable column name within this Page's side columns. */
  readonly id: string;
  /**
   * Places content after the last item attached to a block.
   *
   * @param blockAnchorId - Existing, accessible block ID, including a block with an unmounted row.
   * @param content - Temporary content retained by the Page.
   * @returns The new item's removal key.
   * @throws If detached, the ID is blank or inaccessible, or insertion or notification fails.
   */
  append(blockAnchorId: string, content: ReactNode): string;
  /**
   * Places content before the first item attached to a block.
   *
   * @param blockAnchorId - Existing, accessible block ID, including a block with an unmounted row.
   * @param content - Temporary content retained by the Page.
   * @returns The new item's removal key.
   * @throws If detached, the ID is blank or inaccessible, or insertion or notification fails.
   */
  prepend(blockAnchorId: string, content: ReactNode): string;
  /**
   * Inserts one item into a block's list and publishes the new order.
   *
   * @param blockAnchorId - Existing, nonblank block ID preserved as supplied without checking the DOM.
   * @param index - Zero-based position within this block, including the end.
   * @param content - Temporary React content held by reference.
   * @returns Stable item ID allocated by the controller, using crypto.randomUUID() by default.
   * @throws If detached, the anchor is inaccessible, the position is invalid, ID generation or observation fails,
   * or a subscriber fails after insertion.
   */
  insert(blockAnchorId: string, index: number, content: ReactNode): string;
  /**
   * Removes one item without changing the identity of its siblings.
   *
   * @param itemId - Key returned by an insertion into this column.
   * @returns False without notification when the item is absent or the column detached.
   * @throws If releasing the last block observer or notifying subscribers fails after removal.
   */
  remove(itemId: string): boolean;
  /**
   * Clears every item at one anchor or throughout this column.
   *
   * @param blockAnchorId - Block to clear. Omit to release all groups.
   * @returns Publishes once if any content was removed.
   * @throws If releasing the last block observer or notifying subscribers fails after removal.
   */
  clear(blockAnchorId?: string): void;
}

/**
 * One temporary item in a `SideColumn`, retained even while its block is outside the viewport.
 *
 * Two comments beside the same paragraph share a `blockAnchorId`. Each has
 * its own `id` so the column can remove one without affecting the other.
 * The renderer passes the item to `bridge.Item` to display its content.
 */
export interface SideItem {
  /** Stable removal key for this item, independent of its position. */
  readonly id: string;
  /** Original block ID supplied by the extension. The model never retains a DOM node. */
  readonly blockAnchorId: string;
  /**
   * The React node supplied for this item, such as `<Comment />` in
   * `comments.append("block-1", <Comment />)`. The column keeps the caller's
   * content by reference without rendering or serializing it. The default
   * `bridge.Item` displays this content beside the corresponding block.
   */
  readonly content: ReactNode;
}
