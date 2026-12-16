/** Ordered lists of temporary side items, grouped by the original Page block ID. */
import type { ReactNode } from "react";
import type { SideColumnItem, SideColumnSnapshot } from "../types";
import type { SideColumn } from "./types";

/** Owns the items of one column until its Page removes it. */
export class MountedSideColumn implements SideColumn {
  private readonly groups = new Map<string, SideColumnItem[]>();
  private cachedSnapshot?: SideColumnSnapshot;

  /**
   * Creates an empty column owned by one layout.
   *
   * @param id - Nonblank identity already checked for uniqueness by the layout.
   * @param generateId - Allocates a unique item ID through the owning Page layout.
   * @param publish - Invalidates the owning layout after a list changes.
   */
  constructor(
    readonly id: string,
    private generateId: (() => string) | undefined,
    private publish: (() => void) | undefined,
  ) {}

  /**
   * Captures list order without copying React content or exposing mutable groups.
   *
   * @returns The same snapshot until membership changes, including across sibling edits.
   */
  get snapshot(): SideColumnSnapshot {
    if (!this.cachedSnapshot) {
      const items: SideColumnItem[] = [];
      for (const group of this.groups.values()) {
        for (const item of group) {
          items.push(item);
        }
      }
      this.cachedSnapshot = Object.freeze({ id: this.id, items: Object.freeze(items) });
    }
    return this.cachedSnapshot;
  }

  /**
   * Places content after the last item attached to a block.
   *
   * @param blockAnchorId - Stable block ID, including an unmounted block.
   * @param content - Temporary content retained by the Page.
   * @returns The new item's removal key.
   * @throws If detached, the ID is blank, or insertion or notification fails.
   */
  append(blockAnchorId: string, content: ReactNode): string {
    return this.insert(blockAnchorId, this.groups.get(blockAnchorId)?.length ?? 0, content);
  }

  /**
   * Places content before the first item attached to a block.
   *
   * @param blockAnchorId - Stable block ID, including an unmounted block.
   * @param content - Temporary content retained by the Page.
   * @returns The new item's removal key.
   * @throws If detached, the ID is blank, or insertion or notification fails.
   */
  prepend(blockAnchorId: string, content: ReactNode): string {
    return this.insert(blockAnchorId, 0, content);
  }

  /**
   * Inserts one item into a block's list and publishes the new order.
   *
   * @param blockAnchorId - Nonblank ID preserved as supplied without checking the DOM.
   * @param index - Zero-based position within this block, including the end.
   * @param content - Temporary React content held by reference.
   * @returns Stable item ID allocated by the layout, using crypto.randomUUID() by default.
   * @throws If detached, the anchor or position is invalid, ID generation fails,
   * or a subscriber fails after insertion.
   */
  insert(blockAnchorId: string, index: number, content: ReactNode): string {
    if (!this.generateId) {
      throw new Error("Cannot insert into a detached side column");
    }
    if (!blockAnchorId.trim()) {
      throw new TypeError("A side item requires a nonblank block ID");
    }
    const group = this.groups.get(blockAnchorId) ?? [];
    if (!Number.isInteger(index) || index < 0 || index > group.length) {
      throw new RangeError("Side item index is outside the block's list");
    }
    const id = this.generateId();
    group.splice(index, 0, Object.freeze({ id, blockAnchorId, content }));
    this.groups.set(blockAnchorId, group);
    this.invalidate();
    return id;
  }

  /**
   * Removes one item without changing the identity of its siblings.
   *
   * @param itemId - Key returned by an insertion into this column.
   * @returns False without notification when the item is absent or the column detached.
   * @throws If a subscriber fails after removal.
   */
  remove(itemId: string): boolean {
    for (const [anchor, group] of this.groups) {
      const index = group.findIndex((item) => item.id === itemId);
      if (index !== -1) {
        group.splice(index, 1);
        if (!group.length) {
          this.groups.delete(anchor);
        }
        this.invalidate();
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
   * @throws If a subscriber fails after removal.
   */
  clear(blockAnchorId?: string): void {
    if (blockAnchorId === undefined) {
      if (!this.groups.size) {
        return;
      }
      this.groups.clear();
    } else if (!this.groups.delete(blockAnchorId)) {
      return;
    }
    this.invalidate();
  }

  /**
   * Disconnects a retained column handle from its former Page.
   *
   * @returns Releases content and both owner callbacks without publishing during teardown.
   */
  detach(): void {
    this.generateId = undefined;
    this.publish = undefined;
    this.groups.clear();
    this.cachedSnapshot = undefined;
  }

  /**
   * Drops the previous snapshot before the layout can synchronously read this column.
   *
   * @returns The owning layout has been notified of the membership change.
   * @throws Propagates notification failures.
   */
  private invalidate(): void {
    this.cachedSnapshot = undefined;
    this.publish?.();
  }
}
