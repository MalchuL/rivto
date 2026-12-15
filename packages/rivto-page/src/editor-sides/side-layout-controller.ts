/** Page-local ownership of side columns and React layout snapshots. */
import { Listeners } from "@chulane/rivto-utils";
import {
  MountedSideColumn,
  type SideColumn,
  type SideColumnOptions,
  type SideColumnItem,
  type SideContent,
  type SideNodeRegistration,
} from "./side-column";
import type { SideNodeStore } from "./side-node-store";

/** Optional host capabilities for one Page occurrence. */
export interface SideLayoutControllerOptions {
  /** Storage borrowed until teardown. Without it only temporary React nodes can be added. */
  readonly store?: SideNodeStore;
  /**
   * Allocates an identity for each unnamed column or new item in this Page.
   *
   * @returns A unique nonblank string. Defaults to crypto.randomUUID().
   */
  readonly generateId?: () => string;
}

/** Content and rules captured together for one render and layout pass. */
export interface SideColumnSnapshot {
  /** Stable ID and optional host renderer for this column. */
  readonly options: SideColumn["options"];
  /** List operations scoped to this column for use by its renderer. */
  readonly operations: Omit<SideColumn, "options">;
  /** Items grouped by original anchor in list order, retaining the supplied React nodes. */
  readonly items: readonly SideColumnItem[];
}

/** Owns the ordered side columns for a single occurrence of a Page. */
export class SideLayoutController {
  private readonly registrations = new Map<string, SideNodeRegistration>();
  private readonly columns = new Map<string, MountedSideColumn>();
  private readonly listeners = new Listeners<{ changed: void }>();
  private destroyed = false;
  private current?: readonly SideColumnSnapshot[];
  private readonly generateId: () => string;
  private readonly store?: SideNodeStore;

  /**
   * Creates the column owner for one Page and borrows its optional storage.
   *
   * @param options - Host storage and ID generator. The controller never destroys the store.
   */
  constructor(options: SideLayoutControllerOptions = {}) {
    this.generateId = options.generateId ?? (() => crypto.randomUUID());
    this.store = options.store;
  }

  /**
   * Reads all columns in creation order, including empty columns.
   *
   * @returns A referentially stable snapshot until membership, ordering or a renderer registration changes.
   */
  get snapshot(): readonly SideColumnSnapshot[] {
    return (this.current ??= Array.from(this.columns.values(), (column) =>
      column.getSnapshot(this.registrations),
    ));
  }

  /**
   * Observes column and item additions and removals in this Page.
   *
   * @param listener - Called after a new snapshot becomes available.
   * @returns A disposer for this subscription.
   * @throws If this controller has already been destroyed.
   */
  subscribe(listener: () => void): () => void {
    this.assertActive();
    return this.listeners.subscribe("changed", listener);
  }

  /**
   * Mounts the matching stored nodes across this Page, including previously unknown types.
   *
   * @param registration - Unique renderer for a stored node type.
   * @returns An idempotent disposer hiding this renderer's nodes without deleting data.
   * @throws If destroyed or if the type is empty or already registered here.
   */
  register(registration: SideNodeRegistration): () => void {
    this.assertActive();
    const { type } = registration;
    if (!type.trim() || this.registrations.has(type)) {
      throw new TypeError(`Invalid or duplicate side node type "${type}"`);
    }
    this.registrations.set(type, registration);
    let active = true;
    this.publish();
    return () => {
      if (active && this.registrations.get(type) === registration) {
        active = false;
        this.registrations.delete(type);
        this.publish();
      }
    };
  }

  /**
   * Places content after the last item at an anchor in a mounted column.
   *
   * @param columnId - ID chosen by the host when adding the column.
   * @param blockAnchorId - Block owning the ordered list.
   * @param content - Temporary React child or stored node description.
   * @returns The generated item ID used for removal.
   * @throws If destroyed, the column is missing, or the column rejects the insertion.
   */
  append(columnId: string, blockAnchorId: string, content: SideContent): string {
    return this.requireColumn(columnId).append(blockAnchorId, content);
  }

  /**
   * Places content before the first item at an anchor in a mounted column.
   *
   * @param columnId - ID chosen by the host when adding the column.
   * @param blockAnchorId - Block owning the ordered list.
   * @param content - Temporary React child or stored node description.
   * @returns The generated item ID used for removal.
   * @throws If destroyed, the column is missing, or the column rejects the insertion.
   */
  prepend(columnId: string, blockAnchorId: string, content: SideContent): string {
    return this.requireColumn(columnId).prepend(blockAnchorId, content);
  }

  /**
   * Places content at the given position at an anchor in a mounted column.
   *
   * @param columnId - ID chosen by the host when adding the column.
   * @param blockAnchorId - Block owning the ordered list.
   * @param index - Zero-based position including temporary items, up to the list length.
   * @param content - Temporary React child or stored node description.
   * @returns The generated item ID used for removal.
   * @throws If destroyed, the column is missing, or the column rejects the insertion.
   */
  insert(columnId: string, blockAnchorId: string, index: number, content: SideContent): string {
    return this.requireColumn(columnId).insert(blockAnchorId, index, content);
  }

  /**
   * Removes a temporary or stored item from its mounted column, including hidden types.
   *
   * @param itemId - Page-wide identity returned by an insertion.
   * @returns Whether a column removed the item.
   * @throws If destroyed or the host rejects deletion.
   */
  remove(itemId: string): boolean {
    this.assertActive();
    for (const column of this.columns.values()) {
      if (column.remove(itemId)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Clears one anchor or the entire column, including stored nodes.
   *
   * @param columnId - Mounted column to clear.
   * @param blockAnchorId - Restrict removal to this block when supplied.
   * @returns Removes matching items and publishes the change.
   * @throws If destroyed, the column is missing or deletion fails.
   */
  clear(columnId: string, blockAnchorId?: string): void {
    this.requireColumn(columnId).clear(blockAnchorId);
  }

  /**
   * Attaches an independent column until removal or Page disposal.
   *
   * @param options - Host renderer and optional stable ID. Unnamed columns are always temporary.
   * @returns The mounted column to receive arbitrary React nodes and persisted content.
   * @throws If destroyed, the ID is blank or taken, or notification fails.
   */
  addColumn(options: SideColumnOptions): SideColumn {
    this.assertActive();
    const id = options.id ?? this.generateId();
    if (!id.trim() || this.columns.has(id)) {
      throw new Error(`Invalid or duplicate side column ID "${id}"`);
    }
    const column = new MountedSideColumn(
      { ...options, id },
      options.id === undefined ? undefined : this.store,
      () => this.allocateItemId(),
      () => this.publish(),
    );
    this.columns.set(id, column);
    this.publish();
    return column;
  }

  /**
   * Resolves a mounted column without creating or changing any stored data.
   *
   * @param id - Stable column identity.
   * @returns The live column, or undefined when it is absent or detached.
   */
  getColumn(id: string): SideColumn | undefined {
    return this.columns.get(id);
  }

  /**
   * Detaches a column and releases its items, even if an extension retains the column.
   *
   * @param column - Column originally returned by this controller.
   * @returns False for foreign or previously removed columns. Stored nodes remain intact.
   */
  removeColumn(column: SideColumn): boolean {
    const mounted = this.columns.get(column.options.id);
    if (!mounted || mounted !== column) {
      return false;
    }
    this.columns.delete(column.options.id);
    mounted.detach();
    this.publish();
    return true;
  }

  /**
   * Permanently detaches all columns and releases subscriptions for this Page.
   *
   * @returns The snapshot is empty and no column can publish into the old layout.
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
    this.registrations.clear();
    try {
      this.publish();
    } finally {
      this.listeners.clear();
    }
  }

  /**
   * Resolves the host's column without guessing geometry for an unknown ID.
   *
   * @param id - Column targeted by a mutation.
   * @returns The mounted column.
   * @throws If the Page was destroyed or the ID is unknown.
   */
  private requireColumn(id: string): SideColumn {
    this.assertActive();
    const column = this.getColumn(id);
    if (!column) {
      throw new Error(`Unknown side column "${id}"`);
    }
    return column;
  }

  /**
   * Protects React identity across all columns, including temporarily hidden persisted items.
   *
   * @returns A unique item ID generated by the host or the platform.
   * @throws If the generator returns an empty or already occupied ID.
   */
  private allocateItemId(): string {
    const id = this.generateId();
    if (!id.trim() || this.store?.getNode(id)) {
      throw new Error(`Invalid or duplicate side item ID "${id}"`);
    }
    for (const column of this.columns.values()) {
      if (column.hasItem(id)) {
        throw new Error(`Duplicate side item ID "${id}"`);
      }
    }
    return id;
  }

  /**
   * Rejects attempts to attach resources to a disposed Page.
   *
   * @returns The controller still accepts columns and subscriptions.
   * @throws If the Page has released the controller.
   */
  private assertActive(): void {
    if (this.destroyed) {
      throw new Error("The side layout has been destroyed");
    }
  }

  /**
   * Invalidates the cached snapshot before notifying subscribed views.
   *
   * @returns Views can read the latest snapshot on demand.
   * @throws Propagates listener errors.
   */
  private publish(): void {
    this.current = undefined;
    this.listeners.emit("changed");
  }
}
