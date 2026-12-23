/** Typed access to a single value owned by a document plugin. */
import type { PortableValue } from "@chulane/rivto-utils";
import type { PluginData, PluginPatch, PluginPath } from "../storage/types";

/**
 * Binds one plugin-defined structure to a fixed path without caching its contents.
 *
 * Use one adapter per record when several operations share its shape and address. The
 * adapter borrows the plugin view without observing the document. Subscribe through that
 * view when the UI needs to react to edits.
 *
 * @typeParam Value - Expected portable structure, defaulting to any portable value.
 * The plugin owns runtime schema checks for its specific fields.
 *
 * @example
 * ```ts
 * type View = { position: { x: number; y: number }; visible: boolean };
 * const data = document.pluginData.getPluginData("canvas");
 * const view = new PluginDataAdapter<View>(data, ["views", "main"]);
 * view.getOrCreate(() => ({ position: { x: 0, y: 0 }, visible: true }));
 * view.patch({ position: { x: 8 } });
 * ```
 */
export class PluginDataAdapter<Value extends PortableValue = PortableValue> {
  private readonly path: PluginPath;

  /**
   * Captures a relative address without reading or creating any records.
   *
   * Validation happens when an operation uses the path. Changing the original path array
   * later cannot redirect the adapter. Use a string ID as a map key when the record must
   * survive list reordering.
   *
   * @param data - Borrowed access to one plugin namespace.
   * @param path - Field path copied on construction. Use [] for the entire namespace.
   * Numeric segments track list positions. For set and initialization the path must end
   * in a field or be empty. An existing list object can also be patched by index.
   *
   * @example
   * ```ts
   * const path = ["views", "main"];
   * const title = new PluginDataAdapter<string>(data, path);
   * path[1] = "other";
   * title.set("Overview"); // Writes to views.main.
   * ```
   */
  constructor(
    private readonly data: Pick<PluginData, "get" | "set" | "patch">,
    path: PluginPath,
  ) {
    this.path = [...path];
  }

  /**
   * Reads the current value, including peer edits, snapshot replacements and undo.
   *
   * Each read resolves the path again. A deleted record stays absent until a write recreates
   * it. The generic parameter describes the expected shape without converting stored values.
   *
   * @returns A detached copy, or undefined when the address is absent or unreachable.
   * @throws If the stored path contains an invalid key or index.
   *
   * @example
   * ```ts
   * const title = new PluginDataAdapter<string | null>(data, ["title"]);
   * title.set(null);
   * title.get(); // null
   * data.delete(["title"]);
   * title.get(); // undefined
   * ```
   */
  get(): Value | undefined {
    return this.data.get<Value>(this.path);
  }

  /**
   * Replaces the complete structure at the captured path in a document transaction.
   *
   * Missing map parents are created as needed. A replacement discards omitted keys and can
   * overwrite changes made since the last read. Prefer patch for independent field edits.
   *
   * @param value - Portable contents of the new structure, including all fields to retain.
   * @returns The value has been written without replacing sibling records.
   * @throws If the path is not writable or the value is not portable.
   *
   * @example
   * ```ts
   * const labels = new PluginDataAdapter<string[]>(data, ["labels"]);
   * labels.set(["draft", "review"]);
   * labels.set(["published"]); // Only "published" remains.
   * ```
   */
  set(value: Value): void {
    this.data.set(this.path, value);
  }

  /**
   * Merges partial fields into the existing object at the captured path.
   *
   * Existing child maps retain their identity. A missing child receives only the supplied
   * fields, so initialize required nested records before sending partial edits. Setting a
   * field to null stores null. Remove a field through the underlying plugin view.
   *
   * @param changes - Nested object edits with complete replacements for arrays and primitives.
   * @returns Supplied fields are written together while omitted fields retain peer edits.
   * @throws If the path is invalid, the object is absent or changes are not portable.
   *
   * @example
   * ```ts
   * type View = { position: { x: number; y: number } };
   * const view = new PluginDataAdapter<View>(data, ["view"]);
   * view.set({ position: { x: 1, y: 2 } });
   * view.patch({ position: { x: 5 } });
   * view.get(); // { position: { x: 5, y: 2 } }
   * ```
   */
  patch(changes: PluginPatch<Value>): void {
    this.data.patch(this.path, changes);
  }

  /**
   * Initializes a missing value on demand, preserving existing values including null.
   *
   * The check is local. Disconnected peers can both initialize the same path.
   *
   * Concurrent initializers create distinct maps even when their factories return equal
   * values. One map can replace the other on sync. For shared editing, create the record
   * once and synchronize its CRDT state before peers patch it. A read can also return
   * undefined for an incompatible parent, in which case the subsequent write can fail.
   *
   * @param create - Synchronous factory called only when the current read returns undefined.
   * @returns The existing detached value or the factory result after a successful write.
   * @throws Propagates read, factory and write failures.
   *
   * @example
   * ```ts
   * const count = new PluginDataAdapter<number>(data, ["count"]);
   * count.set(0);
   * count.getOrCreate(() => 10); // 0, factory skipped
   * data.delete(["count"]);
   * count.getOrCreate(() => 10); // Stores and returns 10.
   * ```
   */
  getOrCreate(create: () => Value): Value {
    const current = this.get();
    if (current !== undefined) {
      return current;
    }
    const value = create();
    this.set(value);
    return value;
  }
}
