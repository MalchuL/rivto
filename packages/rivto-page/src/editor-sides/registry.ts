import { Listeners } from "@chulane/rivto-utils";
import type { EditorSideRegistration } from "./types";

/** Owns the editor side presentation registrations within the host scope in which it was created. */
export class EditorSideRegistry {
  private readonly entries = new Map<string, EditorSideRegistration>();
  private readonly listeners = new Listeners<{ changed: void }>();
  private version = 0;

  /**
   * Reads the current presentation revision.
   *
   * @returns Monotonic revision updated on registration and removal.
   */
  get revision(): number {
    return this.version;
  }

  /**
   * Registers a type's renderer and positioning together.
   *
   * Existing persisted cards become visible in mounted views when their type is
   * registered. The caller owns the returned disposer and can attach it to the
   * registration lifecycle of its extension.
   *
   * @param entry - Renderer and presentation for a unique nonblank type.
   * @returns Idempotent disposer removing this registration.
   * @throws If the type is invalid or already registered,
   * the layout contains an invalid offset or layer list, or publication fails.
   */
  register(entry: EditorSideRegistration): () => void {
    const { type, layout } = entry;
    if (!type.trim() || this.entries.has(type)) {
      throw new Error(`Invalid or already registered side-block type "${type}"`);
    }
    const offset = layout?.offset;
    if (offset !== undefined && !Number.isFinite(offset)) {
      throw new TypeError(`Side-block type "${type}" offset must be a finite number of CSS pixels`);
    }
    const layers = layout?.layers;
    if (
      layers !== undefined &&
      (!Array.isArray(layers) ||
        !layers.length ||
        [...layers].some((name) => typeof name !== "string" || !name.trim()))
    ) {
      throw new TypeError(
        `Side-block type "${type}" must use a nonempty list of nonblank layer names`,
      );
    }
    this.entries.set(type, entry);
    let active = true;
    /**
     * Removes this registration and publishes its departure once.
     *
     * @returns Releases the type without removing a later registration.
     */
    const dispose = () => {
      if (!active) {
        return;
      }
      active = false;
      this.entries.delete(type);
      this.notify();
    };
    try {
      this.notify();
    } catch (error) {
      try {
        dispose();
      } catch (rollbackError) {
        throw new AggregateError([error, rollbackError], "Side publication and rollback failed");
      }
      throw error;
    }
    return dispose;
  }

  /**
   * Resolves the presentation for an exact persisted type.
   *
   * @param type - Persisted editor side type.
   * @returns The registered entry, or undefined if no renderer is installed.
   */
  get(type: string): EditorSideRegistration | undefined {
    return this.entries.get(type);
  }

  /**
   * Observes registration changes in mounted views.
   *
   * @param listener - Callback invoked when the revision advances.
   * @returns Disposer for the subscription.
   */
  subscribe(listener: () => void): () => void {
    return this.listeners.subscribe("changed", listener);
  }

  /**
   * Advances the snapshot and publishes the change to registered views.
   *
   * @returns Subscribers have been notified of the new revision.
   * @throws Propagates listener failures to the caller.
   */
  private notify(): void {
    this.version += 1;
    this.listeners.emit("changed");
  }
}
