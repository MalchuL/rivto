import { RevisionStore } from "../../internal-store";
import type { SideBlockRegistration } from "./types";

/** Owns the side-block presentation registrations within the host scope in which it was created. */
export class SideLayoutRegistry {
  private readonly entries = new Map<string, SideBlockRegistration>();
  private readonly store = new RevisionStore();

  /**
   * Reads the current presentation revision.
   *
   * @returns Monotonic revision updated on registration and removal.
   */
  get revision(): number {
    return this.store.revision;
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
  register(entry: SideBlockRegistration): () => void {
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
      this.store.changed();
    };
    return this.store.publishRegistration(dispose, "Side-block publication and rollback failed");
  }

  /**
   * Resolves the presentation for an exact persisted type.
   *
   * @param type - Persisted side-block type.
   * @returns The registered entry, or undefined if no renderer is installed.
   */
  get(type: string): SideBlockRegistration | undefined {
    return this.entries.get(type);
  }

  /**
   * Observes registration changes in mounted views.
   *
   * @param listener - Callback invoked when the revision advances.
   * @returns Disposer for the subscription.
   */
  subscribe(listener: () => void): () => void {
    return this.store.subscribe(listener);
  }
}
