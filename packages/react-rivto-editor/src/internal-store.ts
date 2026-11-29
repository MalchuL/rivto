import { Listeners } from "@chulane/rivto-utils";

/** Small observable revision used by presentation registries. */
export class RevisionStore {
  private readonly listeners = new Listeners<{ changed: void }>();
  private value = 0;

  /**
   * Reads the store's current monotonic revision.
   *
   * @returns Current revision number.
   */
  get revision(): number {
    return this.value;
  }

  /**
   * Subscribes to revision changes.
   *
   * @param listener - Callback invoked when the observed state changes.
   * @returns A function that removes the listener.
   */
  subscribe(listener: () => void): () => void {
    return this.listeners.subscribe("changed", listener);
  }

  /**
   * Increments the revision and synchronously notifies a snapshot of listeners.
   */
  changed(): void {
    this.value += 1;
    this.listeners.emit("changed");
  }

  /**
   * Announces a registration after its disposer has been secured.
   *
   * A failed notification rolls the registration back immediately, even when
   * the caller is outside an extension's setup. Rollback may notify listeners again.
   *
   * @param dispose - Idempotent release of the registration being announced.
   * @param errorMessage - Message for the aggregate if publication and rollback both fail.
   * @returns The disposer for the published registration.
   * @throws The publication error, or both failures if rollback also throws.
   */
  publishRegistration(dispose: () => void, errorMessage: string): () => void {
    try {
      this.changed();
    } catch (error) {
      try {
        dispose();
      } catch (cleanupError) {
        throw new AggregateError([error, cleanupError], errorMessage);
      }
      throw error;
    }
    return dispose;
  }

  /**
   * Removes all revision listeners without resetting the revision.
   */
  clear(): void {
    this.listeners.clear();
  }
}
