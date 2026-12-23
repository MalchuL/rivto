/** Ordered lists of temporary side items, grouped by the original Page block ID. */
import type { ComponentType, ReactNode } from "react";
import type { SideColumnRenderProps } from "../bridge";
import type { SideColumn, SideItem } from "./types";

/**
 * Captures one column's registration and ordered items when the controller reads its snapshot.
 *
 * `EditorSides` reads this immutable snapshot to choose the column renderer.
 * Keeping that component alongside its items avoids a second lookup by
 * column ID. The mounted Page supplies the bridge separately, so a change
 * of bridge leaves this snapshot and the controller's registrations intact.
 *
 * Adding a comment produces a new snapshot for that column with the same
 * component in `render` and an additional `SideItem` in `items`. Previously read
 * snapshots keep their original lists.
 */
export interface SideColumnSnapshot {
  /** Column identity within the owning Page. The host can reuse it after removal. */
  readonly id: string;
  /**
   * React component for the entire column. After `addColumn("comments", CommentsColumn)`,
   * this field holds the original `CommentsColumn` reference. React renders
   * `<CommentsColumn bridge={bridge} items={column.items} />` with the Page's
   * chosen components and the current side items from this snapshot.
   *
   * When the host omits the component, the controller stores `undefined`.
   * Other snapshot sources may omit this field. In both cases the default
   * renderer places all items inside one `bridge.Column` in snapshot order.
   */
  readonly render?: ComponentType<SideColumnRenderProps>;
  /** Groups in first insertion order, with list order preserved inside each block. */
  readonly items: readonly SideItem[];
}

/** Owns the items of one column until its Page removes it. */
export class MountedSideColumn implements SideColumn {
  /** Each block gets its own ordered list. The map keeps groups in first insertion order. */
  private readonly itemsByBlockAnchorId = new Map<string, SideItem[]>();
  /**
   * Caches the column ID, optional host component and flattened list of items
   * so repeated reads return the same object. After an edit or detachment, the next
   * read rebuilds it.
   */
  private cachedSnapshot?: SideColumnSnapshot;

  /**
   * Creates an empty column owned by one Page's side column controller.
   *
   * @param id - Nonblank identity already checked for uniqueness by the controller.
   * @param prepareItemInsertion - Checks block membership, allocates a unique item ID
   * through the owning SideColumnsController and starts observing the anchor if needed.
   * @param onColumnChanged - Notifies the controller after an edit and identifies blocks
   * whose last item in this column was removed.
   * @param render - Optional component for the entire column, supplied to `addColumn`.
   * This column keeps the reference until detachment and publishes it in each snapshot.
   * The Page view supplies the bridge and current items when React renders the component.
   */
  constructor(
    readonly id: string,
    private prepareItemInsertion: ((blockAnchorId: string) => string) | undefined,
    private onColumnChanged: ((removedBlockAnchorIds?: readonly string[]) => void) | undefined,
    private render?: ComponentType<SideColumnRenderProps>,
  ) {}

  /**
   * Captures list order without copying React content or exposing mutable groups.
   *
   * The snapshot pairs the component supplied to `addColumn` with the current
   * items from all block groups. For example, after appending two comments,
   * `render` still holds one reference to `CommentsColumn` and `items` holds
   * two side items, each with its own ID, block anchor and content. Reading the snapshot
   * never invokes the component. For the default column view, `render` is
   * explicitly set to `undefined`.
   *
   * @returns The same snapshot across edits to other columns. Changing this
   * column's items or detaching it causes the next read to build a new snapshot.
   */
  get snapshot(): SideColumnSnapshot {
    if (!this.cachedSnapshot) {
      const items: SideItem[] = [];
      for (const itemsForBlock of this.itemsByBlockAnchorId.values()) {
        for (const item of itemsForBlock) {
          items.push(item);
        }
      }
      this.cachedSnapshot = Object.freeze({
        id: this.id,
        render: this.render,
        items: Object.freeze(items),
      });
    }
    return this.cachedSnapshot;
  }

  /**
   * Checks whether this column still needs the Page's shared removal observer.
   *
   * @param blockAnchorId - Original ID of the block whose side items belong to this group.
   * @returns Whether this column retains any items for the block.
   */
  hasAnchor(blockAnchorId: string): boolean {
    return this.itemsByBlockAnchorId.has(blockAnchorId);
  }

  /**
   * Places content after the last item attached to a block.
   *
   * @param blockAnchorId - Existing, accessible block ID, including a block with an unmounted row.
   * @param content - Temporary content retained by the Page.
   * @returns The new item's removal key.
   * @throws If detached, the ID is blank or inaccessible, or insertion or notification fails.
   */
  append(blockAnchorId: string, content: ReactNode): string {
    return this.insert(
      blockAnchorId,
      this.itemsByBlockAnchorId.get(blockAnchorId)?.length ?? 0,
      content,
    );
  }

  /**
   * Places content before the first item attached to a block.
   *
   * @param blockAnchorId - Existing, accessible block ID, including a block with an unmounted row.
   * @param content - Temporary content retained by the Page.
   * @returns The new item's removal key.
   * @throws If detached, the ID is blank or inaccessible, or insertion or notification fails.
   */
  prepend(blockAnchorId: string, content: ReactNode): string {
    return this.insert(blockAnchorId, 0, content);
  }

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
  insert(blockAnchorId: string, index: number, content: ReactNode): string {
    if (!this.prepareItemInsertion) {
      throw new Error("Cannot insert into a detached side column");
    }
    if (!blockAnchorId.trim()) {
      throw new TypeError("A side item requires a nonblank block ID");
    }
    const itemsForBlock = this.itemsByBlockAnchorId.get(blockAnchorId) ?? [];
    if (!Number.isInteger(index) || index < 0 || index > itemsForBlock.length) {
      throw new RangeError("Side item index is outside the block's list");
    }
    const id = this.prepareItemInsertion(blockAnchorId);
    itemsForBlock.splice(index, 0, Object.freeze({ id, blockAnchorId, content }));
    this.itemsByBlockAnchorId.set(blockAnchorId, itemsForBlock);
    this.invalidate();
    return id;
  }

  /**
   * Removes one item without changing the identity of its siblings.
   *
   * @param itemId - Key returned by an insertion into this column.
   * @returns False without notification when the item is absent or the column detached.
   * @throws If releasing the last block observer or notifying subscribers fails after removal.
   */
  remove(itemId: string): boolean {
    for (const [blockAnchorId, itemsForBlock] of this.itemsByBlockAnchorId) {
      const index = itemsForBlock.findIndex((item) => item.id === itemId);
      if (index !== -1) {
        itemsForBlock.splice(index, 1);
        if (itemsForBlock.length) {
          this.invalidate();
        } else {
          this.clear(blockAnchorId);
        }
        return true;
      }
    }
    return false;
  }

  /**
   * Clears every item at one anchor or throughout this column.
   *
   * @param blockAnchorId - Block to clear. Omit to release all groups.
   * @returns Publishes once if any content was removed.
   * @throws If releasing the last block observer or notifying subscribers fails after removal.
   */
  clear(blockAnchorId?: string): void {
    if (blockAnchorId !== undefined) {
      if (this.clearAnchorSilently(blockAnchorId)) {
        this.onColumnChanged?.([blockAnchorId]);
      }
    } else if (this.itemsByBlockAnchorId.size) {
      const removedBlockAnchorIds = [...this.itemsByBlockAnchorId.keys()];
      this.itemsByBlockAnchorId.clear();
      this.invalidate(removedBlockAnchorIds);
    }
  }

  /**
   * Removes a block's items silently so the controller can publish all columns together.
   *
   * Only this column's cached snapshot is invalidated. The caller decides when
   * to notify subscribers. `clear(blockAnchorId)` publishes immediately for a single column,
   * while block deletion waits until every column has dropped the same anchor.
   *
   * @param blockAnchorId - Original ID of the block whose side items belong to this group.
   * @returns Whether this column changed.
   */
  clearAnchorSilently(blockAnchorId: string): boolean {
    if (!this.itemsByBlockAnchorId.delete(blockAnchorId)) {
      return false;
    }
    this.cachedSnapshot = undefined;
    return true;
  }

  /**
   * Disconnects a retained column handle from its former Page.
   *
   * Releases content, the host component and both owner callbacks without publishing during teardown.
   *
   * @returns Former anchors whose removal subscriptions the controller can now release.
   */
  detach(): string[] {
    const removedBlockAnchorIds = [...this.itemsByBlockAnchorId.keys()];
    this.prepareItemInsertion = undefined;
    this.onColumnChanged = undefined;
    this.render = undefined;
    this.itemsByBlockAnchorId.clear();
    this.cachedSnapshot = undefined;
    return removedBlockAnchorIds;
  }

  /**
   * Drops the previous snapshot before the controller can synchronously read this column.
   *
   * @param removedBlockAnchorIds - Anchors whose last item in this column was removed.
   * @returns The owning controller has been notified of the membership change.
   * @throws Propagates notification failures.
   */
  private invalidate(removedBlockAnchorIds?: readonly string[]): void {
    this.cachedSnapshot = undefined;
    this.onColumnChanged?.(removedBlockAnchorIds);
  }
}
