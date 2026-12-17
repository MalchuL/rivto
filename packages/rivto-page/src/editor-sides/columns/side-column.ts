/** Ordered lists of temporary side items, grouped by the original Page block ID. */
import type { ReactNode } from "react";
import type { SideColumnItem, SideColumnSnapshot } from "../types";
import type { SideColumn } from "./types";

/** Owns the items of one column until its Page removes it. */
export class MountedSideColumn implements SideColumn {
  private readonly columnItems = new Map<string, SideColumnItem[]>();
  /**
   * Caches this column's ID and flattened list of items so repeated reads return
   * the same object. After an edit or detachment, the next read rebuilds it.
   */
  private cachedSnapshot?: SideColumnSnapshot;

  /**
   * Creates an empty column owned by one layout.
   *
   * @param id - Nonblank identity already checked for uniqueness by the layout.
   * @param prepareItemInsertion - Checks block membership, allocates a unique item ID through the owning
   * Page layout and starts observing the anchor if needed.
   * @param onColumnChanged - Notifies the layout after an edit and identifies blocks
   * whose last item in this column was removed.
   */
  constructor(
    readonly id: string,
    private prepareItemInsertion: ((blockAnchorId: string) => string) | undefined,
    private onColumnChanged: ((removedBlockAnchorIds?: readonly string[]) => void) | undefined,
  ) {}

  /**
   * Captures list order without copying React content or exposing mutable groups.
   *
   * @returns The same snapshot until membership changes, including across sibling edits.
   */
  get snapshot(): SideColumnSnapshot {
    if (!this.cachedSnapshot) {
      const items: SideColumnItem[] = [];
      for (const blockItems of this.columnItems.values()) {
        for (const item of blockItems) {
          items.push(item);
        }
      }
      this.cachedSnapshot = Object.freeze({ id: this.id, items: Object.freeze(items) });
    }
    return this.cachedSnapshot;
  }

  /**
   * Checks whether this column still needs the Page's shared removal observer.
   *
   * @param id - Original block identity.
   * @returns Whether this column retains any items for the block.
   */
  hasAnchor(id: string): boolean {
    return this.columnItems.has(id);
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
    return this.insert(blockAnchorId, this.columnItems.get(blockAnchorId)?.length ?? 0, content);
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
   * @returns Stable item ID allocated by the layout, using crypto.randomUUID() by default.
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
    const blockItems = this.columnItems.get(blockAnchorId) ?? [];
    if (!Number.isInteger(index) || index < 0 || index > blockItems.length) {
      throw new RangeError("Side item index is outside the block's list");
    }
    const id = this.prepareItemInsertion(blockAnchorId);
    blockItems.splice(index, 0, Object.freeze({ id, blockAnchorId, content }));
    this.columnItems.set(blockAnchorId, blockItems);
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
    for (const [blockAnchorId, blockItems] of this.columnItems) {
      const index = blockItems.findIndex((item) => item.id === itemId);
      if (index !== -1) {
        blockItems.splice(index, 1);
        if (blockItems.length) {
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
    } else if (this.columnItems.size) {
      const removedBlockAnchorIds = [...this.columnItems.keys()];
      this.columnItems.clear();
      this.invalidate(removedBlockAnchorIds);
    }
  }

  /**
   * Removes a block's items silently so the layout can publish all columns together.
   *
   * Only this column's cached snapshot is invalidated. The caller decides when
   * to notify subscribers. clear(id) publishes immediately for a single column,
   * while block deletion waits until every column has dropped the same anchor.
   *
   * @param id - Original block identity.
   * @returns Whether this column changed.
   */
  clearAnchorSilently(id: string): boolean {
    if (!this.columnItems.delete(id)) {
      return false;
    }
    this.cachedSnapshot = undefined;
    return true;
  }

  /**
   * Disconnects a retained column handle from its former Page.
   *
   * Releases content and both owner callbacks without publishing during teardown.
   *
   * @returns Former anchors whose removal subscriptions the layout can now release.
   */
  detach(): string[] {
    const removedBlockAnchorIds = [...this.columnItems.keys()];
    this.prepareItemInsertion = undefined;
    this.onColumnChanged = undefined;
    this.columnItems.clear();
    this.cachedSnapshot = undefined;
    return removedBlockAnchorIds;
  }

  /**
   * Drops the previous snapshot before the layout can synchronously read this column.
   *
   * @param removedBlockAnchorIds - Anchors whose last item in this column was removed.
   * @returns The owning layout has been notified of the membership change.
   * @throws Propagates notification failures.
   */
  private invalidate(removedBlockAnchorIds?: readonly string[]): void {
    this.cachedSnapshot = undefined;
    this.onColumnChanged?.(removedBlockAnchorIds);
  }
}
