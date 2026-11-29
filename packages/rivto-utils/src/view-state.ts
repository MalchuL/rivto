/** Owner-scoped storage for transient snapshots retained across view mounts. */

import { Listeners } from "./listeners";

/** Immutable transient snapshot for one item, retained by reference. */
export type ViewState = Readonly<Record<string, unknown>>;

/** Whole replacement snapshot or pure function returning one from the current snapshot. */
export type ViewStateUpdate = ViewState | ((previous: ViewState) => ViewState);

/** Shared snapshot for every item without retained state. */
const EMPTY_VIEW_STATE: ViewState = Object.freeze({});
/** Aggregate error message for failed view listeners. */
const LISTENER_ERROR_MESSAGE = "Failed to notify view state listeners";

interface ViewStateEntry {
  snapshot: ViewState;
  release?: () => void;
}

/** Keeps the latest transient snapshots for live items within one view owner. */
export class ViewStateStore {
  private readonly entries = new Map<string, ViewStateEntry>();
  private readonly listeners = new Listeners<Record<string, void>>();
  private has: ((id: string) => boolean) | undefined;

  /**
   * Creates a store with membership supplied by its owner.
   *
   * Snapshots are retained by reference. The store releases removal subscriptions,
   * and callers own any separate disposal required by the values they store.
   *
   * @param has - Checks whether an ID is eligible when it has no retained snapshot.
   * @param subscribeRemoval - Optional addressed removal observer. Owners that omit
   * it call remove when they remove an item from their source. The observer may
   * report removal during setup. It returns a disposer on success and is
   * responsible for rolling back its own registration if setup throws.
   */
  constructor(
    has: (id: string) => boolean,
    private subscribeRemoval?: (id: string, remove: () => void) => () => void,
  ) {
    this.has = has;
  }

  /**
   * Reads the retained snapshot without subscribing or triggering a render.
   *
   * @param id - Stable ID in this view.
   * @returns The stored reference, or the shared empty snapshot when no state exists.
   */
  get(id: string): ViewState {
    return this.entries.get(id)?.snapshot ?? EMPTY_VIEW_STATE;
  }

  /**
   * Replaces the entire transient snapshot and synchronously notifies listeners for this ID.
   *
   * Keep snapshots immutable and return the previous reference to skip a write.
   * An empty object clears the snapshot. When a removal observer is supplied,
   * the first nonempty snapshot starts one subscription for the ID. Clearing
   * the snapshot releases that subscription even while view listeners remain.
   *
   * @param id - Stable ID in this view.
   * @param update - Snapshot to retain by reference or a pure function of the current snapshot.
   * @returns The snapshot has been updated. Writes to missing items or a destroyed
   * store have no effect. The owner must report removal before an ID is reused.
   * @throws If the updater, a host read, subscription, or cleanup fails. Listener
   * failures are collected after attempting every addressed callback.
   */
  set(id: string, update: ViewStateUpdate): void {
    if (!this.has) {
      return;
    }
    let entry = this.entries.get(id);
    if (!entry) {
      if (!this.has(id) || !this.has) {
        return;
      }
      // The owner's membership check can create an entry before returning.
      entry = this.entries.get(id);
    }
    const previous = entry?.snapshot ?? EMPTY_VIEW_STATE;
    let snapshot: ViewState;
    if (typeof update === "function") {
      snapshot = update(previous);
      if (!this.has || this.entries.get(id) !== entry || (entry && entry.snapshot !== previous)) {
        return;
      }
    } else {
      snapshot = update;
    }
    if (Object.is(previous, snapshot)) {
      return;
    }
    if (Reflect.ownKeys(snapshot).length === 0) {
      if (entry) {
        this.removeEntry(id, entry);
      }
      return;
    }
    if (entry) {
      entry.snapshot = snapshot;
      this.listeners.emitAndCollectErrors(id, LISTENER_ERROR_MESSAGE);
    } else {
      this.addEntry(id, snapshot);
    }
  }

  /**
   * Observes snapshot changes for one ID, including changes from and to empty state.
   *
   * An idle subscription is independent of the owner's removal observer. It
   * stays active through clearing and item removal until disposed or destroyed.
   * Repeated registration of the same callback for an ID shares one subscription.
   *
   * @param id - Stable ID in this view, which may currently have no state.
   * @param listener - Callback invoked after a change to the addressed snapshot.
   * @returns An idempotent disposer for the callback, or a no-op after destruction.
   */
  subscribe(id: string, listener: () => void): () => void {
    if (!this.has) {
      return () => {};
    }
    return this.listeners.subscribe(id, listener);
  }

  /**
   * Clears the snapshot and any removal subscription for an item.
   *
   * @param id - ID removed by the view owner.
   * @returns The snapshot has been cleared and listeners for the ID have been
   * notified. An ID without state has no effect.
   * @throws If host subscription cleanup or a listener fails. Both failures
   * are reported if cleanup and listener delivery fail together.
   */
  remove(id: string): void {
    const entry = this.entries.get(id);
    if (entry) {
      this.removeEntry(id, entry);
    }
  }

  /**
   * Permanently clears snapshots and listeners and attempts every outstanding subscription cleanup.
   *
   * Drops the owner callbacks and listeners before invoking disposers so a
   * retained store does not keep the owner or views alive, and cleanup cannot
   * write new snapshots or register listeners. The owner disconnects its views
   * before destroying the store. Destruction emits no changes.
   *
   * @returns The store is empty, subsequent writes are ignored, and repeated
   * destruction does not retry a failed disposer.
   * @throws AggregateError when any host subscription cleanup fails.
   */
  destroy(): void {
    this.has = undefined;
    this.subscribeRemoval = undefined;
    this.listeners.clear();
    const errors: unknown[] = [];
    for (const [id, entry] of this.entries) {
      try {
        this.removeEntry(id, entry);
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length) {
      throw new AggregateError(errors, "Failed to release view state");
    }
  }

  /**
   * Registers the entry before observing removal so synchronous removal can cancel it.
   *
   * The initial snapshot becomes visible after setup succeeds, provided setup
   * has neither removed the entry nor supplied a newer snapshot.
   *
   * @param id - Live item whose first snapshot is being stored.
   * @param snapshot - Initial nonempty snapshot for this item.
   * @returns The entry observes removal and its snapshot has been announced, or
   * a subscription invalidated during setup has already been released.
   * @throws If host subscription setup, immediate release, or a listener fails.
   */
  private addEntry(id: string, snapshot: ViewState): void {
    const entry: ViewStateEntry = { snapshot: EMPTY_VIEW_STATE };
    this.entries.set(id, entry);
    if (this.subscribeRemoval) {
      const remove = () => this.removeEntry(id, entry);
      let release: () => void;
      try {
        release = this.subscribeRemoval(id, remove);
      } catch (error) {
        try {
          remove();
        } catch (rollbackError) {
          throw new AggregateError(
            [error, rollbackError],
            "Failed to set up and roll back view state",
          );
        }
        throw error;
      }
      if (this.entries.get(id) !== entry) {
        release();
        return;
      }
      entry.release = release;
    }
    if (entry.snapshot === EMPTY_VIEW_STATE) {
      entry.snapshot = snapshot;
      this.listeners.emitAndCollectErrors(id, LISTENER_ERROR_MESSAGE);
    }
  }

  /**
   * Removes this entry before releasing its subscription so stale callbacks are harmless.
   *
   * Drops the retained snapshot and disposer even if the host keeps the removal
   * callback after cleanup fails.
   *
   * @param id - Addressed item ID.
   * @param entry - Entry expected to be current for this item.
   * @returns The matching snapshot and its subscription are released, and
   * listeners are notified if the live item has no replacement snapshot.
   * @throws If host subscription cleanup or a listener fails.
   */
  private removeEntry(id: string, entry: ViewStateEntry): void {
    if (this.entries.get(id) !== entry) {
      return;
    }
    this.entries.delete(id);
    const hadSnapshot = entry.snapshot !== EMPTY_VIEW_STATE;
    entry.snapshot = EMPTY_VIEW_STATE;
    const release = entry.release;
    entry.release = undefined;
    let cleanupFailure: { error: unknown } | undefined;
    try {
      release?.();
    } catch (error) {
      cleanupFailure = { error };
    }
    try {
      if (hadSnapshot && this.has && !this.entries.has(id)) {
        this.listeners.emitAndCollectErrors(id, LISTENER_ERROR_MESSAGE);
      }
    } catch (error) {
      if (cleanupFailure) {
        throw new AggregateError([cleanupFailure.error, error], "Failed to clear view state");
      }
      throw error;
    }
    if (cleanupFailure) {
      throw cleanupFailure.error;
    }
  }
}
