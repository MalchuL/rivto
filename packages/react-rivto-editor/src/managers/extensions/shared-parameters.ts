/** Public declaration map for editor-local contribution values. @module */

import type { EdgelessSharedParameters } from "../../extensions/edgeless/edgeless-control-class";

/**
 * Maps shared keys to the type of one contributed item.
 *
 * Extensions can augment this interface through the public package entry point
 * to let independent contributors and readers agree on their keys and values.
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- Public declaration merge point.
export interface SharedParameters extends EdgelessSharedParameters {}

/** String keys declared by the editor and its extensions. */
export type SharedParameterKey = Extract<keyof SharedParameters, string>;

/** Claims and observations for one editor's shared parameters. */
export interface SharedParametersApi {
  /**
   * Adds one claim for an item and notifies the key's listeners if it becomes visible.
   *
   * Equal items share a visible entry using Map key equality. Claims made during
   * synchronous setup belong to that installation. Otherwise they last until
   * disposal or editor shutdown.
   *
   * @param key - Declared shared parameter key.
   * @param item - Item for that key.
   * @returns Idempotent disposer for this claim. Releasing the last claim removes
   * the item and notifies the key's listeners.
   * @throws If the editor is destroyed or a listener throws. If publishing
   * fails, this claim is released before the error propagates.
   */
  contribute<Key extends SharedParameterKey>(
    key: Key,
    item: NoInfer<SharedParameters[Key]>,
  ): () => void;

  /**
   * Reads the current distinct items for the requested key.
   *
   * The frozen list preserves insertion order and keeps its identity until the
   * visible values change. Reading does not reserve a claim.
   *
   * @param key - Declared shared parameter key.
   * @returns Readonly snapshot, or the shared empty snapshot when no items are claimed.
   */
  values<Key extends SharedParameterKey>(key: Key): readonly SharedParameters[Key][];

  /**
   * Subscribes to visible changes to one shared parameter.
   *
   * A callback receives no arguments and can read the current snapshot when
   * called. Subscriptions made during synchronous setup belong to that
   * installation. All remaining subscriptions end at editor shutdown.
   *
   * @param key - Declared shared parameter key.
   * @param listener - Callback invoked synchronously when the key's visible items change.
   * @returns Idempotent disposer for this subscription.
   * @throws If the editor is destroyed.
   */
  subscribe<Key extends SharedParameterKey>(key: Key, listener: () => void): () => void;
}
