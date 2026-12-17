/** Public paths, partial updates and live access to one document plugin's data. */
import type { PortableValue } from "@chulane/rivto-utils";

/**
 * Object keys and zero-based list positions. Public paths are relative to one plugin namespace.
 *
 * An empty path selects the namespace. Strings are literal keys, including dots and
 * numeric strings. A number selects the current occupant of a list position, which can
 * change after an insertion or deletion.
 *
 * @example
 * ```ts
 * const field: PluginPath = ["threads", "0", "title"]; // Map key "0".
 * const item: PluginPath = ["order", 0]; // First list entry.
 * const literal: PluginPath = ["view.zoom"]; // One key, not two.
 * ```
 */
export type PluginPath = readonly (string | number)[];

/**
 * Only object fields are partial. Array entries and primitives remain complete values.
 *
 * Recursion stops at a list because a patch replaces the entire list. Each new entry must
 * therefore include every required field of its element type.
 */
type PatchValue<Value> =
  Value extends Record<string, PortableValue>
    ? Partial<{ [Key in keyof Value]: PatchValue<Value[Key]> }>
    : Value;

/**
 * Only an object can be the target of a plugin patch.
 *
 * For a union, only record members contribute fields. A primitive or list alone yields
 * never. Optional keys describe omitted edits. Explicit undefined fails portable
 * validation.
 *
 * @typeParam Value - Stored structure, defaulting to any portable value.
 *
 * @example
 * ```ts
 * type View = { position: { x: number; y: number }; labels: string[] };
 * const move: PluginPatch<View> = { position: { x: 8 } };
 * const clearLabels: PluginPatch<View> = { labels: [] };
 * ```
 */
export type PluginPatch<Value = PortableValue> = PatchValue<
  Extract<Value, Record<string, PortableValue>>
>;

/**
 * Live access to the data of one plugin, without document or observer lifecycle controls.
 *
 * Paths use literal keys and current list positions. For stable identity use a map keyed
 * by record ID. A previously captured path follows replacements and history changes.
 *
 * Keep this path-based API stable. Reads, writes and subscriptions use the same
 * address, including for individual primitive fields. Separate map and array
 * wrappers still needed paths to follow replacements. Adapting detached CRDT
 * containers would also require tracking ownership and subscriptions on attachment.
 * Revisit this design only for a concrete use case the current API cannot express.
 *
 * Obtain a view from the document manager. Reads and subscriptions leave missing records
 * absent. Use set to initialize a record and patch to edit it in place.
 *
 * @example
 * ```ts
 * const notes = document.pluginData.getPluginData("notes");
 * const thread = ["threads", "t1"];
 * notes.set(thread, { title: "Review", resolved: false });
 * notes.patch(thread, { resolved: true });
 * notes.get([...thread, "title"]); // "Review"
 * ```
 */
export interface PluginData {
  /**
   * Copies one portable value and all its descendants out of collaborative storage.
   *
   * Read the narrowest path you need. Reading a list or object copies its entire subtree.
   * Mutating the copy has no effect on the document.
   *
   * @typeParam Value - Expected portable shape. The plugin checks its schema at runtime.
   * @param path - Relative keys and indices. Omit it or use [] to read the entire namespace.
   * @returns Detached data, or undefined for a missing entry or incompatible parent.
   * A stored null remains distinguishable from a missing field.
   * @throws For unsafe keys or invalid positions.
   *
   * @example
   * ```ts
   * data.set(["labels"], ["draft"]);
   * const labels = data.get<string[]>(["labels"]);
   * labels?.push("local");
   * data.get(["labels", 1]); // undefined
   * ```
   */
  get<Value extends PortableValue = PortableValue>(path?: PluginPath): Value | undefined;
  /**
   * Replaces one field in a transaction, preserving independently collaborative siblings.
   *
   * The address remains writable after deletion. A later write recreates missing
   * object ancestors, so check existence before applying a delayed edit to a removed record.
   * For independent peer writes, initialize and synchronize the shared parent first.
   *
   * Replacing an object detaches its old children, including any omitted fields. Use patch
   * when other clients may be editing those fields.
   *
   * @param path - Relative path ending in a literal object key, or [] to replace this namespace.
   * @param value - Portable value. Nested objects and arrays become shared containers.
   * @returns The field is stored, creating absent maps along the path if needed.
   * @throws For invalid keys, non-portable values, missing array positions or incompatible parents.
   * Use splice to replace a list entry.
   *
   * @example
   * ```ts
   * data.set(["view"], { zoom: 1, visible: true });
   * data.set(["view", "zoom"], 2); // Keeps visible.
   * data.set(["view"], { zoom: 3 }); // Removes visible.
   * ```
   */
  set(path: PluginPath, value: PortableValue): void;
  /**
   * Updates supplied fields recursively in an existing object in one transaction.
   *
   * Independent edits merge when peers share the same underlying maps. Two clients creating
   * a missing child map concurrently can overwrite each other. Synchronize those maps before
   * editing their fields independently. Use delete to remove keys and splice for list edits.
   *
   * @param path - Relative address of a shared object, including [] for the namespace.
   * @param changes - Portable fields to merge. Arrays and primitives replace their fields.
   * @returns Omitted keys are preserved. Missing child objects are created as supplied.
   * @throws For invalid paths, absent or non-object targets, or non-portable changes.
   *
   * @example
   * ```ts
   * data.set(["view"], { position: { x: 1, y: 2 }, labels: ["old"] });
   * data.patch(["view"], { position: { x: 5 }, labels: [] });
   * data.get(["view"]); // { position: { x: 5, y: 2 }, labels: [] }
   * ```
   */
  patch(path: PluginPath, changes: PluginPatch): void;
  /**
   * Removes a field without creating missing parents.
   *
   * Deleting a container removes its descendants. Empty parent maps remain in place. A
   * stored null counts as an existing value.
   *
   * @param path - Relative path ending in a field name. Omit it or use [] to remove this namespace.
   * @returns Whether the field existed and was removed.
   * @throws For invalid paths or a final numeric index. Use splice to remove list entries.
   *
   * @example
   * ```ts
   * data.set(["view", "title"], null);
   * data.delete(["view", "title"]); // true
   * data.delete(["view", "title"]); // false
   * data.get(["view"]); // {}
   * ```
   */
  delete(path?: PluginPath): boolean;
  /**
   * Removes consecutive entries and inserts portable values in one transaction.
   *
   * **Arrays only.** If the path points to a map, splice throws a TypeError
   * and leaves the map unchanged. To edit a list inside a map, pass the path
   * to the list itself. Use patch to update individual map fields.
   *
   * The range is checked against the list before deletion. Negative offsets and counts
   * beyond the end are rejected. Only insertion at zero with no deletions can initialize a
   * missing list field.
   *
   * @param path - Relative list address, including [] for an array namespace.
   * @param index - Zero-based start of the range. Use the current length to append.
   * @param deleteCount - Number of entries to remove. Zero inserts before the current position.
   * @param items - Portable values in insertion order. An empty edit creates nothing.
   * @returns The list is edited in place. Insertion at zero can create a missing list.
   * @throws If the range exceeds the list or contains negative or non-integer offsets,
   * for non-portable items, invalid paths, missing array positions or incompatible parents.
   *
   * @example
   * ```ts
   * data.set(["order"], ["a", "c"]);
   * data.splice(["order"], 1, 0, "b");
   * data.splice(["order"], 0, 1, "first");
   * data.get(["order"]); // ["first", "b", "c"]
   * ```
   */
  splice(path: PluginPath, index: number, deleteCount: number, ...items: PortableValue[]): void;
  /**
   * Observes the namespace and its descendants once per affected transaction.
   *
   * Registration does not invoke the listener. Read once for the initial value and release
   * the subscription when the consumer stops displaying this namespace.
   *
   * Each path starts inside this plugin. An empty path marks creation, replacement
   * or deletion of the namespace. Splices report the list itself. Treat paths as
   * locations to reread, not an ordered log of individual writes.
   *
   * @param listener - Receives one nonempty, read-only batch after local, remote or history changes.
   * Pass each path directly to data.get() to read the affected field in this plugin.
   * Read current data in the callback, including undefined for deleted fields.
   * @returns An idempotent disposer for this subscription.
   *
   * @example
   * ```ts
   * data.set([], { title: "Draft" });
   * const stop = data.subscribe((paths) => {
   *   for (const path of paths) {
   *     console.log(path, data.get(path));
   *   }
   * });
   * data.set(["title"], "Review"); // Logs ["title"] and "Review".
   * stop();
   * ```
   */
  subscribe(listener: (paths: readonly PluginPath[]) => void): () => void;
  /**
   * Observes a captured path, including nested edits and replacement of its ancestors.
   *
   * Array insertions and deletions invalidate every subscribed position in that list.
   *
   * The path is copied on registration. A listener follows the same address after deletion
   * and recreation. Replacing a parent can trigger the listener even if the selected value
   * stays equal. The callback receives only matching paths, relative to the plugin
   * root. Replacing an ancestor reports that ancestor. Watching [] selects all changes.
   *
   * @param path - Relative object keys and positions, even if currently absent.
   * @param listener - Called once per affected transaction with a nonempty, read-only batch
   * of matching paths. Pass each path directly to data.get(), including changed ancestors.
   * Read the current value with get(path), even if an ancestor was removed.
   * @returns An idempotent disposer for this subscription.
   * @throws If the path contains invalid keys or positions.
   *
   * @example
   * ```ts
   * data.set(["view"], { zoom: 1, visible: true });
   * const path = ["view", "zoom"];
   * const stop = data.subscribe(path, (paths) => {
   *   console.log(paths, data.get(path));
   * });
   * data.patch(["view"], { visible: false }); // Silent.
   * data.patch(["view"], { zoom: 2, visible: true }); // Logs [["view", "zoom"]] and 2.
   * data.set(["view"], { zoom: 3 }); // Logs [["view"]] and 3.
   * stop();
   * ```
   */
  subscribe(path: PluginPath, listener: (paths: readonly PluginPath[]) => void): () => void;
}
