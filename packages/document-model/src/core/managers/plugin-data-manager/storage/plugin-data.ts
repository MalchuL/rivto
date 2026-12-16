/** Live reads, transactional edits and subscriptions scoped to one plugin namespace. */
import type { CRDTType } from "@chulane/crdt-doc";
import {
  assertPortableRecord,
  assertPortableValue,
  type PortableValue,
} from "@chulane/rivto-utils";
import { isCRDTArray, isCRDTMap } from "../../../utils";
import type { PluginDataChanges, PluginDataCRDT, SharedMap } from "./internal-types";
import type { PluginData, PluginPatch, PluginPath } from "./types";
import {
  assertValidArrayIndex,
  convertPortableValueToCRDT,
  getPluginAddress,
  isAffectsPluginPath,
  mergeMap,
  readPluginValue,
} from "./utils";

/**
 * Each operation resolves the current value, including after replacement, undo and snapshot loads.
 *
 * The manager owns the shared root and its observer. This view retains the namespace ID
 * and borrows access to storage. Multiple views of the same ID see each other’s writes
 * through the document.
 *
 * @example
 * ```ts
 * const first = document.pluginData.getPluginData("notes");
 * const second = document.pluginData.getPluginData("notes");
 * first.set(["title"], "Review");
 * second.get(["title"]); // "Review"
 * ```
 */
export class PluginDataImpl implements PluginData {
  /**
   * Binds the validated namespace without creating any document records or subscriptions.
   *
   * The manager validates the ID once. Every operation prefixes its relative path with this
   * ID, so even an empty path addresses only the selected namespace.
   *
   * @param id - Trimmed, safe plugin identifier.
   * @param root - Document map keyed by plugin ID, shared for the manager's lifetime.
   * @param crdt - Borrowed transaction and container factories for edits under this ID.
   * @param changes - Shared event source. Each subscription receives only this plugin’s paths.
   */
  constructor(
    private readonly id: string,
    private readonly root: SharedMap,
    private readonly crdt: PluginDataCRDT,
    private readonly changes: PluginDataChanges,
  ) {}

  /**
   * Reads one detached field, list item or entire plugin namespace.
   *
   * Resolve the full path before copying data. Reading a leaf avoids materializing unrelated
   * branches. Missing keys and out-of-range indices both yield undefined.
   *
   * @typeParam Value - Expected portable shape. No runtime schema check is performed.
   *
   * @param path - Relative keys and zero-based positions, defaulting to the namespace.
   * @returns A portable copy, or undefined for a missing entry or incompatible parent.
   * @throws If any path segment is invalid.
   *
   * @example
   * ```ts
   * data.set(["rows"], [{ title: "First" }]);
   * data.get<string>(["rows", 0, "title"]); // "First"
   * data.get(["rows", 1]); // undefined
   * ```
   */
  get<Value extends PortableValue = PortableValue>(path: PluginPath = []): Value | undefined {
    const value = this.resolve(getPluginAddress(this.id, path));
    return value === undefined ? undefined : readPluginValue<Value>(value);
  }

  /**
   * Replaces one field while leaving its siblings attached, or replaces the namespace at [].
   *
   * Build the detached replacement before opening the transaction. Only the parent path can
   * create intermediate maps. A numeric segment must refer to an existing list entry.
   *
   * @param path - Relative address ending with a map key. List entries are edited with splice.
   * @param value - Portable data to attach as shared objects and arrays or a primitive.
   * @returns The field is stored in one transaction, creating missing map parents as needed.
   * @throws If validation fails, an array position is absent or the parent is not a map.
   *
   * @example
   * ```ts
   * data.set(["rows"], [{ title: "First" }]);
   * data.set(["rows", 0, "title"], "Updated");
   * ```
   */
  set(path: PluginPath, value: PortableValue): void {
    const address = getPluginAddress(this.id, path);
    const key = address.pop();
    if (typeof key !== "string") {
      throw new TypeError("Use splice to replace plugin array entries");
    }
    assertPortableValue(value, "pluginData");
    const shared = convertPortableValueToCRDT(value, this.crdt);
    this.crdt.transact(() => {
      const parent = this.resolve(address, true);
      if (!isCRDTMap(parent)) {
        throw new TypeError("Expected a plugin map");
      }
      parent.set(key, shared);
    });
  }

  /**
   * Applies validated fields to a live shared map without recreating a deleted target.
   *
   * The target must already be a map, including when a numeric segment selects it.
   * Validation covers the entire patch before the first write because a transaction does not
   * roll back earlier edits on failure.
   *
   * @param path - Relative address of the existing object to update.
   * @param changes - Fields to merge recursively, replacing arrays and primitive values.
   * @returns Supplied fields are written together without visiting omitted siblings.
   * @throws For invalid paths, missing maps or non-portable changes.
   *
   * @example
   * ```ts
   * data.set(["rows"], [{ x: 0, y: 1 }]);
   * data.patch(["rows", 0], { x: 2 });
   * data.get(["rows", 0]); // { x: 2, y: 1 }
   * ```
   */
  patch(path: PluginPath, changes: PluginPatch): void {
    // Resolve only the live CRDT map reference here. mergeMap reads the fields
    // it updates inside the transaction.
    const target = this.resolve(getPluginAddress(this.id, path));
    if (!isCRDTMap(target)) {
      throw new TypeError("Expected an existing plugin map");
    }
    assertPortableRecord(changes, "pluginData");
    this.crdt.transact(() => mergeMap(this.crdt, target, changes, "patch"));
  }

  /**
   * Removes a field or the whole namespace without creating absent maps.
   *
   * Resolve the parent without creation. A missing parent, incompatible container or absent
   * key returns false without opening a transaction. Subscriptions keep following the path
   * after removal.
   *
   * @param path - Relative field address, defaulting to this plugin's entire namespace.
   * @returns Whether this transaction removed an existing field.
   * @throws If the path is invalid or ends with a list position.
   *
   * @example
   * ```ts
   * data.set([], { title: "Review" });
   * data.delete(); // Removes this namespace.
   * data.delete(); // false
   * ```
   */
  delete(path: PluginPath = []): boolean {
    const address = getPluginAddress(this.id, path);
    const key = address.pop();
    if (typeof key !== "string") {
      throw new TypeError("Use splice to delete plugin array entries");
    }
    const parent = this.resolve(address);
    if (!isCRDTMap(parent) || !parent.has(key)) {
      return false;
    }
    this.crdt.transact(() => parent.delete(key));
    return true;
  }

  /**
   * Removes a validated range and inserts a batch without replacing other list entries.
   *
   * **Arrays only.** If the path points to a map, splice throws a TypeError
   * and leaves the map unchanged. To edit a list inside a map, pass the path
   * to the list itself. Use patch to update individual map fields.
   *
   * Check the bounds and prepare inserted values before removing any entries. Both mutations
   * share a transaction so observers see the resulting list. A missing list field can be
   * initialized with a nonempty insertion at zero.
   *
   * @param path - Relative address of a list, including [] for an array namespace.
   * @param index - Current insertion or deletion position, including the end for appends.
   * @param deleteCount - Number of consecutive entries to remove before insertion.
   * @param items - Portable entries in insertion order.
   * @returns The range is replaced in one transaction. An empty edit creates nothing.
   * @throws If the range, items or target container are invalid.
   *
   * @example
   * ```ts
   * data.set(["order"], ["a", "b"]);
   * data.splice(["order"], 1, 1, "c", "d");
   * data.get(["order"]); // ["a", "c", "d"]
   * ```
   */
  splice(path: PluginPath, index: number, deleteCount: number, ...items: PortableValue[]): void {
    const address = getPluginAddress(this.id, path);
    assertValidArrayIndex(index);
    assertValidArrayIndex(deleteCount);
    const list = this.resolve(address);
    if (list === undefined && index === 0 && deleteCount === 0) {
      if (items.length) {
        this.set(path, items);
      }
      return;
    }
    if (!isCRDTArray(list)) {
      throw new TypeError("Expected a plugin array");
    }
    if (index + deleteCount > list.length) {
      throw new RangeError("Plugin array range exceeds length");
    }
    assertPortableValue(items, "pluginData");
    const values = items.map((item) => convertPortableValueToCRDT(item, this.crdt));
    this.crdt.transact(() => {
      if (deleteCount) {
        list.delete(index, deleteCount);
      }
      if (values.length) {
        list.insert(index, ...values);
      }
    });
  }

  /**
   * Observes a captured address from the document root across replacement and undo.
   *
   * The manager groups changes by plugin and emits paths relative to this ID. One match is
   * enough to notify this listener. Replacing an ancestor can invalidate the address even
   * when the previous child received no direct event.
   *
   * @param args - A listener, optionally preceded by a relative path. The listener runs
   * at most once per transaction affecting the selected address or its descendants.
   * Without a path, the listener receives all changed paths in this plugin.
   * A filter keeps matching addresses intact, including shorter ancestor paths.
   * @returns An idempotent disposer for this listener.
   * @throws If the supplied path contains an invalid key or index.
   *
   * @example
   * ```ts
   * const stop = data.subscribe(["view", "zoom"], (paths) => {
   *   console.log(paths, data.get(["view", "zoom"]));
   * });
   * data.set(["view"], { zoom: 2 });
   * stop();
   * ```
   */
  subscribe(
    ...args:
      | [listener: (paths: readonly PluginPath[]) => void]
      | [path: PluginPath, listener: (paths: readonly PluginPath[]) => void]
  ): () => void {
    if (args.length === 1) {
      const [listener] = args;
      // Each registration needs its own disposer even when callbacks are identical.
      return this.changes.subscribe(this.id, (paths) => listener(paths));
    }
    const [path, listener] = args;
    const relative = getPluginAddress(this.id, path).slice(1);
    return this.changes.subscribe(this.id, (paths) => {
      // Most subscriptions miss a targeted edit. Allocate only on the first
      // match and collect the remaining paths in the same pass.
      let matching: PluginPath[] | undefined;
      for (const changed of paths) {
        if (isAffectsPluginPath(relative, changed)) {
          matching ??= [];
          matching.push(changed);
        }
      }
      // Deliver one read-only batch per affected subscription and transaction.
      if (matching) {
        listener(Object.freeze(matching));
      }
    });
  }

  /**
   * Traverses the current document instead of retaining a map or item from a prior revision.
   *
   * For example, resolving ["notes", "rows", 0] for a write must not create an empty notes
   * map if rows is missing. Look ahead for numeric segments before creating the first absent
   * ancestor. Only set enables creation, after removing the final field key.
   *
   * @param address - Validated absolute keys, with an empty address referring to the plugin root.
   * @param create - Inside a field write, create missing object ancestors as shared maps.
   * An absent array position must be inserted explicitly, so no prefix may be created before it.
   * @returns Current shared value, or undefined when the address is absent.
   * @throws On writes that would create a missing prefix before an array position.
   */
  private resolve(address: PluginPath, create = false): CRDTType | undefined {
    let current: CRDTType | undefined = this.root;
    for (const [index, key] of address.entries()) {
      if (typeof key === "number") {
        current = isCRDTArray(current) ? current.get(key) : undefined;
        continue;
      }
      if (!isCRDTMap(current)) {
        return undefined;
      }
      const parent: SharedMap = current;
      current = parent.get(key);
      if (create && current === undefined) {
        if (address.slice(index + 1).some((part) => typeof part === "number")) {
          throw new RangeError("Missing plugin array position");
        }
        current = this.crdt.createDetachedMap();
        parent.set(key, current);
      }
    }
    return current;
  }
}
