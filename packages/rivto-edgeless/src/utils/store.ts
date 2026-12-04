import { Listeners } from "@chulane/rivto-utils";

/** Read-only synchronous snapshot contract suitable for useSyncExternalStore. */
export interface CanvasSnapshot<T> {
  /**
   * Reads the current immutable snapshot.
   *
   * @returns The same reference until the observed value changes.
   */
  get(): T;
  /**
   * Observes snapshot replacements synchronously.
   *
   * @param listener - Callback invoked after the value changes.
   * @returns Cleanup removing this observer.
   */
  subscribe(listener: () => void): () => void;
}

/** Small synchronous store with stable snapshots for React external subscriptions. */
export class Store<T> {
  private readonly listeners = new Listeners<{ changed: void }>();
  /**
   * Creates a store without installing external subscriptions.
   *
   *
   * An owner can keep an observed store alive independently of snapshot readers.
   *
   * @param value - Initial immutable snapshot.
   * @param observationChanged - Called with the store when observation starts or ends.
   */
  constructor(
    private value: T,
    private readonly observationChanged?: (store: Store<T>, observed: boolean) => void,
  ) {}
  /**
   * Reads the current snapshot without allocating.
   *
   * @returns The same reference until set receives a different value.
   */
  get = (): T => {
    return this.value;
  };
  /**
   * Observes changes synchronously.
   *
   * The first subscription starts observation. Removing the last one ends it.
   *
   * @param listener - Callback invoked after replacement.
   * @returns Cleanup removing this callback.
   */
  subscribe = (listener: () => void): (() => void) => {
    const observed = this.listeners.size > 0;
    const unsubscribe = this.listeners.subscribe("changed", listener);
    if (!this.observationChanged) {
      return unsubscribe;
    }
    if (!observed) {
      this.observationChanged(this, true);
    }
    return Store.createObservationDisposer(new WeakRef(this), unsubscribe);
  };
  /**
   * Replaces the snapshot and notifies subscribers when its identity changes.
   *
   * @param value - Next immutable snapshot.
   * @returns All current subscribers have been notified.
   */
  set(value: T): void {
    if (Object.is(value, this.value)) {
      return;
    }
    this.value = value;
    this.listeners.emit("changed");
  }
  /**
   * Releases all observers while retaining the last snapshot.
   *
   * The owner receives the end of observation if there were subscribers.
   *
   * @returns The store no longer has subscribers.
   */
  clear(): void {
    const observed = this.listeners.size > 0;
    this.listeners.clear();
    if (observed) {
      this.observationChanged?.(this, false);
    }
  }

  /**
   * Builds a disposer that can end observation without retaining the store.
   *
   * The returned closure is separate from the store's bound subscribe callback.
   *
   * @param reference - Weak reference to the store that owns the subscription.
   * @param unsubscribe - Exact listener cleanup returned by the event registry.
   * @returns A disposer that also tells the owner when its last observer leaves.
   */
  private static createObservationDisposer<T>(
    reference: WeakRef<Store<T>>,
    unsubscribe: () => void,
  ): () => void {
    return () => {
      const store = reference.deref();
      const wasObserved = store?.listeners.size;
      unsubscribe();
      if (store && wasObserved && store.listeners.size === 0) {
        store.observationChanged?.(store, false);
      }
    };
  }
}
