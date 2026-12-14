/** Page-local ownership of side columns and React layout snapshots. */
import { Listeners } from "@chulane/rivto-utils";
import {
  MountedSideColumn,
  type SideColumn,
  type SideColumnOptions,
  type SideColumnItem,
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
  /** Shared placement rules, including the stable column ID and saved column width. */
  readonly options: Required<SideColumnOptions>;
  /** Items grouped by original anchor in list order, retaining the supplied React nodes. */
  readonly items: readonly SideColumnItem[];
  /**
   * Commits a shared width when column resizing is enabled.
   *
   * @param width - Preferred width in CSS pixels.
   * @returns Updates the host preference or this temporary column's width.
   */
  readonly setWidth?: (width: number) => void;
}

/** Owns the ordered side columns for a single occurrence of a Page. */
export class SideLayoutController {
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
   * @returns A referentially stable snapshot until membership, renderer or column geometry changes.
   */
  get snapshot(): readonly SideColumnSnapshot[] {
    return (this.current ??= Array.from(this.columns.values(), (column) => column.snapshot));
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
   * Attaches an independent column until removal or Page disposal.
   *
   * @param options - Host geometry and optional stable ID. Unnamed columns are always temporary.
   * @returns The mounted column to receive arbitrary React nodes and persisted content.
   * @throws If destroyed, the ID is blank or taken, geometry is invalid, or notification fails.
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
    try {
      this.publish();
    } finally {
      this.listeners.clear();
    }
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
