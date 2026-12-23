/** Owns the ordered side columns and membership subscriptions of one Page instance. */
import { Listeners } from "@chulane/rivto-utils";
import type { ComponentType } from "react";
import { hasBlock, subscribeBlockRemoval } from "../../adapter/block-membership-utils";
import type { BlockEditorBlocks } from "../../adapter/types";
import type { SideColumnRenderProps } from "../bridge";
import { MountedSideColumn, type SideColumn, type SideColumnSnapshot } from "../columns";

/**
 * Keeps temporary side content local to a single Page, even when Pages share a document.
 *
 * The host creates one controller per Page and destroys it on permanent disposal.
 * The controller tracks which items belong to each block. An extension can
 * keep its column across virtual unmounts of the anchored blocks. The mounted
 * view reads `snapshot` to decide which items to render and where to place them.
 *
 * @example
 * ```ts
 * const controller = new SideColumnsController(adapter.blocks);
 * const notes = controller.addColumn("notes");
 * const id = notes.append("block-1", "Check this paragraph");
 * notes.remove(id);
 * controller.destroy();
 * ```
 */
export class SideColumnsController {
  /** Maps each block ID to the removal observer disposer shared by all columns using that block. */
  private readonly blockRemovalSubscriptions = new Map<string, () => void>();
  private readonly columns = new Map<string, MountedSideColumn>();
  private readonly listeners = new Listeners<{ changed: void }>();
  /**
   * Keeps the ordered array of column snapshots stable between notifications.
   * Publishing clears it so the next read builds a new array while reusing
   * the snapshots of unchanged columns.
   */
  private cachedSnapshot?: readonly SideColumnSnapshot[];
  private destroyed = false;

  /**
   * Binds the side column controller to the block source for this Page without reading the full tree.
   *
   * @param blocks - Borrowed Page blocks. One removal observer is shared across all
   * columns using a block and released when its last temporary item disappears.
   */
  constructor(private readonly blocks: BlockEditorBlocks) {}

  /**
   * Reads all columns in creation order, including empty columns.
   *
   * @returns A cached immutable list, reused until the next edit and empty after disposal.
   */
  get snapshot(): readonly SideColumnSnapshot[] {
    return (this.cachedSnapshot ??= Object.freeze(
      Array.from(this.columns.values(), (column) => column.snapshot),
    ));
  }

  /**
   * Observes changes to column membership and the ordered items of each block.
   *
   * @param listener - Called after each change and on disposal, without an initial call.
   * @returns An idempotent disposer for this registration.
   * @throws If the Page has released the controller.
   */
  subscribe(listener: () => void): () => void {
    this.assertActive();
    return this.listeners.subscribe("changed", () => listener());
  }

  /**
   * Adds an empty column at the end of this Page's column list.
   *
   * Choose the component for the whole column here. Use the returned handle
   * to add individual items beside their blocks. This example places comments
   * on the left and requests top alignment for each block's stack of comments.
   *
   * ```tsx
   * function CommentsColumn({ bridge, items }: SideColumnRenderProps) {
   *   return (
   *     <bridge.Column position="left" alignment="top">
   *       {items.map((item) => (
   *         <bridge.Item key={item.id} item={item} />
   *       ))}
   *     </bridge.Column>
   *   );
   * }
   *
   * const comments = controller.addColumn("comments", CommentsColumn);
   * comments.append("block-1", <Comment />);
   * ```
   *
   * The controller stores the same `CommentsColumn` reference in every snapshot
   * of this registration. `EditorSides` supplies the current list of items
   * and the Page's bridge when React renders `CommentsColumn`. The bridge
   * provides the components that draw the column and each item. The host can
   * change the presentation without editing the items or their block anchors.
   *
   * To hide the column, return `null`. The controller keeps the column and its items.
   * Returning only a wrapper such as `<div />` mounts that wrapper alone.
   * Render one `bridge.Item` per visible side item inside `bridge.Column`.
   *
   * @param id - Nonblank name unique within this controller. A removed name can be reused.
   * @param render - Host component that receives `bridge` and `items`, such as
   * `CommentsColumn`. Omit it to show every item in snapshot order using
   * the bridge's defaults. The built-in bridge places the column on the right.
   * @returns The handle to pass to extensions that edit this column.
   * @throws If destroyed, the ID is invalid or taken, or notification fails after addition.
   */
  addColumn(id: string, render?: ComponentType<SideColumnRenderProps>): SideColumn {
    this.assertActive();
    if (!id.trim() || this.columns.has(id)) {
      throw new Error(`Invalid or duplicate side column ID "${id}"`);
    }
    const column = new MountedSideColumn(
      id,
      (blockAnchorId) => this.prepareItemInsertion(blockAnchorId),
      (removedBlockAnchorIds) => this.notifyColumnsChanged(removedBlockAnchorIds),
      render,
    );
    this.columns.set(id, column);
    this.notifyColumnsChanged();
    return column;
  }

  /**
   * Looks up a column without creating it.
   *
   * @param id - Column name within this Page.
   * @returns The attached column, or undefined if absent or already removed.
   */
  getColumn(id: string): SideColumn | undefined {
    return this.columns.get(id);
  }

  /**
   * Removes only the exact handle installed by this controller.
   *
   * @param column - Handle returned by addColumn or getColumn.
   * @returns False for foreign or stale handles, even if a newer column has the same ID.
   * @throws If a block disposer or a listener fails after the column is detached.
   */
  removeColumn(column: SideColumn): boolean {
    const mounted = this.columns.get(column.id);
    if (!mounted || mounted !== column) {
      return false;
    }
    this.columns.delete(column.id);
    this.notifyColumnsChanged(mounted.detach());
    return true;
  }

  /**
   * Permanently detaches all columns and releases subscriptions.
   *
   * @returns Publishes an empty list of columns once. Repeated calls have no effect.
   * @throws Reports observer and final listener failures after clearing all registrations.
   */
  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    for (const column of this.columns.values()) {
      column.detach();
    }
    this.columns.clear();
    try {
      this.notifyColumnsChanged([...this.blockRemovalSubscriptions.keys()]);
    } finally {
      this.listeners.clear();
    }
  }

  /**
   * Allocates an item identity for any column in this Page after insertion validation.
   *
   * Overrides must return a unique, nonblank ID across all columns of this controller.
   * Column names are supplied separately by the host.
   *
   * @returns A new item ID, generated by crypto.randomUUID() by default.
   * @throws If the platform cannot generate a UUID.
   */
  protected generateId(): string {
    return crypto.randomUUID();
  }

  /**
   * Validates every insertion against the current Page scope before allocating an ID.
   *
   * @param blockAnchorId - Block ID shared by all columns displaying content for this block.
   * @returns The generated identity once removal observation is active.
   * @throws If the block is inaccessible or disappears during setup, or the host fails.
   */
  private prepareItemInsertion(blockAnchorId: string): string {
    if (!hasBlock(this.blocks, blockAnchorId)) {
      throw new Error(`Missing or inaccessible side anchor "${blockAnchorId}"`);
    }
    const id = this.generateId();
    this.ensureBlockRemovalSubscription(blockAnchorId);
    return id;
  }

  /**
   * Shares one removal subscription across all columns attached to this block.
   *
   * If the host reports deletion during setup, release the new subscription
   * and abort the insertion before the column stores any content.
   *
   * @param blockAnchorId - Existing block whose removal clears its temporary items.
   * @returns The controller is observing this block through a new or existing subscription.
   * @throws If registration fails or the block disappears during setup.
   */
  private ensureBlockRemovalSubscription(blockAnchorId: string): void {
    if (this.blockRemovalSubscriptions.has(blockAnchorId)) {
      return;
    }
    // A host can report deletion during registration, before returning its disposer.
    let removed = false;
    const stop = subscribeBlockRemoval(this.blocks, blockAnchorId, () => {
      if (removed) {
        return;
      }
      removed = true;
      if (this.blockRemovalSubscriptions.has(blockAnchorId)) {
        // Calling clear() here would let subscribers see the deleted block in
        // columns we haven't reached yet. Publish once after all columns are clean.
        for (const column of this.columns.values()) {
          column.clearAnchorSilently(blockAnchorId);
        }
        this.notifyColumnsChanged([blockAnchorId]);
      }
    });
    if (removed) {
      stop();
      throw new Error(`Side anchor "${blockAnchorId}" disappeared during registration`);
    }
    this.blockRemovalSubscriptions.set(blockAnchorId, () => {
      removed = true;
      stop();
    });
  }

  /**
   * Guards operations that would attach resources to a disposed Page.
   *
   * @returns The controller still accepts subscriptions and columns.
   * @throws If the owner already destroyed the controller.
   */
  private assertActive(): void {
    if (this.destroyed) {
      throw new Error("SideColumnsController has been destroyed");
    }
  }

  /**
   * Invalidates the cached list of column snapshots before notifying views synchronously.
   *
   * @param removedBlockAnchorIds - Blocks dropped by a column, possibly still used by another column.
   * @returns Unused observers have been released and every captured listener has been called.
   * @throws AggregateError after all listeners have run if cleanup or notification failed.
   */
  private notifyColumnsChanged(removedBlockAnchorIds: readonly string[] = []): void {
    this.cachedSnapshot = undefined;
    const errors = removedBlockAnchorIds.length
      ? this.releaseUnusedBlockSubscriptions(removedBlockAnchorIds)
      : [];
    for (const listener of this.listeners.snapshot("changed")) {
      try {
        listener();
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length) {
      throw new AggregateError(errors, "Side column update failed");
    }
  }

  /**
   * Stops observing blocks once their last item has been removed from every column.
   *
   * @param removedBlockAnchorIds - IDs dropped by the edited column or by all columns on disposal.
   * @returns Disposal errors collected so all remaining observers and controller listeners
   * can still be processed before the caller reports failures.
   */
  private releaseUnusedBlockSubscriptions(removedBlockAnchorIds: readonly string[]): unknown[] {
    const errors: unknown[] = [];
    const columns = [...this.columns.values()];
    for (const blockAnchorId of removedBlockAnchorIds) {
      if (columns.some((column) => column.hasAnchor(blockAnchorId))) {
        continue;
      }
      const stop = this.blockRemovalSubscriptions.get(blockAnchorId);
      this.blockRemovalSubscriptions.delete(blockAnchorId);
      try {
        stop?.();
      } catch (error) {
        errors.push(error);
      }
    }
    return errors;
  }
}
