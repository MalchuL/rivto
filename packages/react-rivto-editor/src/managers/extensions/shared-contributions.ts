/** Holds distinct shared contributions and their claims for one React editor. @module */

import { Listeners } from "@chulane/rivto-utils";
import { releaseResources } from "../../utils/release-resources";
import type {
  SharedParameterKey,
  SharedParameters,
  SharedParametersApi,
} from "./shared-parameters";
import type { RegistrationOwner } from "./types";

/** Claims and current snapshot for an occupied key. */
interface SharedContributions {
  readonly claims: Map<unknown, number>;
  snapshot: readonly unknown[];
}

/** Shared frozen snapshot for any key with no contributions. */
const emptySnapshot: readonly never[] = Object.freeze([]);

export class SharedContributionRegistry implements SharedParametersApi {
  private readonly contributions = new Map<SharedParameterKey, SharedContributions>();
  private readonly listeners = new Listeners<Record<SharedParameterKey, void>>();

  /**
   * Creates the shared registry owned by one editor's extension manager.
   *
   * @param owner - Registers releases in the editor and its current setup scope.
   */
  constructor(private readonly owner: Pick<RegistrationOwner, "registerCleanup">) {}

  /**
   * Tracks one claim and publishes the resulting visible change.
   *
   * The disposer is secured before publishing so setup rollback, listener
   * failure, and reentrant shutdown can release this exact claim.
   *
   * @param key - Declared shared parameter key.
   * @param item - Item for the key.
   * @returns Idempotent disposer for this claim.
   * @throws If ownership rejects the registration or a listener fails during
   * publication or rollback.
   */
  contribute<Key extends SharedParameterKey>(
    key: Key,
    item: NoInfer<SharedParameters[Key]>,
  ): () => void {
    const entry = this.contributions.get(key) ?? { claims: new Map(), snapshot: emptySnapshot };
    const previous = entry.snapshot;
    let rollbackSnapshot: readonly unknown[] | undefined;
    const dispose = this.owner.registerCleanup(() =>
      this.releaseClaim(key, entry, item, rollbackSnapshot),
    );

    const count = entry.claims.get(item) ?? 0;
    entry.claims.set(item, count + 1);
    if (count === 0) {
      const published = Object.freeze([...previous, item]);
      entry.snapshot = published;
      this.contributions.set(key, entry);
      try {
        this.notify(key);
      } catch (error) {
        if (entry.snapshot === published) {
          rollbackSnapshot = previous;
        }
        releaseResources([dispose], "Shared contribution publication failed", [error]);
      }
    }
    return dispose;
  }

  /**
   * Borrows the current frozen list for one key in insertion order.
   *
   * @param key - Declared shared parameter key.
   * @returns Stable readonly list, or the shared empty list for an unclaimed key.
   */
  values<Key extends SharedParameterKey>(key: Key): readonly SharedParameters[Key][] {
    // All items enter their bucket through the key-checked contribute method.
    return (this.contributions.get(key)?.snapshot ??
      emptySnapshot) as readonly SharedParameters[Key][];
  }

  /**
   * Observes only changes to the given key's visible items.
   *
   * @param key - Declared shared parameter key.
   * @param listener - Callback invoked synchronously when the snapshot changes.
   * @returns Idempotent disposer for this subscription.
   * @throws If ownership rejects the registration after teardown starts.
   */
  subscribe<Key extends SharedParameterKey>(key: Key, listener: () => void): () => void {
    let unsubscribe: (() => void) | undefined;
    const dispose = this.owner.registerCleanup(() => {
      const release = unsubscribe;
      unsubscribe = undefined;
      release?.();
    });
    unsubscribe = this.listeners.subscribe(key, () => {
      if (unsubscribe) {
        listener();
      }
    });
    return dispose;
  }

  /**
   * Removes one claim and publishes a new snapshot when that item disappears.
   *
   * @param key - Key whose item was claimed.
   * @param entry - Bucket holding the original claim.
   * @param item - Item for which this disposer owns one claim.
   * @param rollbackSnapshot - Prior snapshot if no reentrant publication replaced it.
   * @returns The claim is released, and any visible change has been published.
   * @throws A listener failure after the claim is released.
   */
  private releaseClaim(
    key: SharedParameterKey,
    entry: SharedContributions,
    item: unknown,
    rollbackSnapshot: readonly unknown[] | undefined,
  ): void {
    const count = entry.claims.get(item) ?? 0;
    if (count > 1) {
      entry.claims.set(item, count - 1);
      return;
    }
    entry.claims.delete(item);
    if (entry.claims.size === 0) {
      entry.snapshot = emptySnapshot;
      this.contributions.delete(key);
    } else {
      entry.snapshot = rollbackSnapshot ?? Object.freeze([...entry.claims.keys()]);
    }
    this.notify(key);
  }

  /**
   * Delivers the current key's change to every active subscription.
   *
   * @param key - Shared key whose snapshot changed.
   * @returns Every captured listener has been attempted.
   * @throws The single listener failure, or AggregateError for multiple failures.
   */
  private notify(key: SharedParameterKey): void {
    releaseResources(this.listeners.snapshot(key), "Shared contribution listeners failed");
  }
}
