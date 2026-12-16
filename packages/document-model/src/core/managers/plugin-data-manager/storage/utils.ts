/** Conversion between portable plugin values and collaborative storage, path matching and index validation. */
import type { CRDTDoc, CRDTObserveEvent, CRDTType } from "@chulane/crdt-doc";
import { isDangerousKey, type PortableValue } from "@chulane/rivto-utils";
import { clone, isCRDTArray, isCRDTMap } from "../../../utils";
import type { PluginPath } from "../types";
import type { SharedMap } from "./types";

/**
 * Builds detached shared containers recursively before attaching a replacement.
 *
 * Every object and list becomes a fresh collaborative container. Building the subtree
 * before attachment lets subsequent edits address its children independently. Callers must
 * validate the complete input first.
 *
 * @param value - Validated portable data.
 * @param crdt - Document factories for new collaborative values.
 * @returns A detached map or array ready for attachment, or the original primitive.
 *
 * @example
 * ```ts
 * const rows = convertPortableValueToCRDT([{ title: "First" }], crdt);
 * // Attach the new list once, inside the write transaction.
 * crdt.transact(() => {
 *   map.set("rows", rows);
 * });
 * ```
 */
export function convertPortableValueToCRDT(
  value: PortableValue,
  crdt: Pick<CRDTDoc, "createDetachedMap" | "createDetachedArray">,
): CRDTType {
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (Array.isArray(value)) {
    const array = crdt.createDetachedArray();
    for (const item of value) {
      array.push(convertPortableValueToCRDT(item, crdt));
    }
    return array;
  }
  const map = crdt.createDetachedMap();
  for (const [key, child] of Object.entries(value)) {
    map.set(key, convertPortableValueToCRDT(child, crdt));
  }
  return map;
}

/**
 * Copies one addressed value without exposing adapter objects.
 *
 * Map and list conversions materialize the addressed subtree. Cloning keeps mutations of
 * returned objects out of collaborative storage. Resolve a narrower path first if only one
 * field is needed.
 *
 * @typeParam Value - Expected portable shape supplied by the plugin or the snapshot reader.
 * @param value - Existing stored value after the caller has ruled out a missing key.
 * @returns Detached portable data without checking the plugin-specific schema.
 *
 * @example
 * ```ts
 * const stored = map.get("rows");
 * if (stored !== undefined) {
 *   const rows = readPluginValue<{ title: string }[]>(stored);
 *   rows.push({ title: "Local copy" }); // Leaves the stored list unchanged.
 * }
 * ```
 */
export function readPluginValue<Value extends PortableValue>(value: CRDTType): Value {
  if (isCRDTMap(value)) {
    return clone(value.toObject()) as Value;
  }
  if (isCRDTArray(value)) {
    return clone(value.toArray()) as Value;
  }
  return clone(value) as Value;
}

/**
 * Tests whether a transaction changed a descendant or replaced part of the address.
 *
 * Compare the common prefix first. For an ancestor map, only changes to the next key can
 * affect the selected branch. A list event carries no changed range, so any structural
 * edit can invalidate a subscribed index.
 *
 * @param path - Absolute plugin address including the namespace.
 * @param event - Change relative to the document plugin root.
 * @returns True for overlapping paths, excluding edits to unrelated map keys.
 *
 * @example
 * ```ts
 * const path = ["notes", "view", "zoom"];
 * isAffectsPluginPath(path, { path: ["notes"], keys: ["view"] }); // true
 * isAffectsPluginPath(path, { path: ["notes"], keys: ["order"] }); // false
 * ```
 */
export function isAffectsPluginPath(path: PluginPath, event: CRDTObserveEvent): boolean {
  const common = Math.min(path.length, event.path.length);
  for (let index = 0; index < common; index++) {
    if (path[index] !== event.path[index]) {
      return false;
    }
  }
  if (event.path.length >= path.length || !event.keys.length) {
    return true;
  }
  const key = path[event.path.length];
  return typeof key === "string" && event.keys.includes(key);
}

/**
 * Rejects invalid array offsets before accessing storage.
 *
 * Zero is valid for both a position and a deletion count. This check is independent of
 * list length. For example, an index equal to the length is valid for appending but cannot
 * select an existing item.
 *
 * @param index - Candidate position or count.
 * @returns The argument is a nonnegative safe integer.
 * @throws RangeError for negative, fractional or unsafe values.
 */
export function assertValidArrayIndex(index: number): void {
  if (typeof index !== "number" || !Number.isSafeInteger(index) || index < 0) {
    throw new RangeError("Expected a nonnegative plugin array index or count");
  }
}

/**
 * Copies and validates a path before accessing storage or registering a listener.
 *
 * Copying the segments isolates a subscription from later edits to the caller’s path.
 * Writers can also pop the last key from the result without mutating the input. Dots and
 * numeric strings remain literal map keys.
 *
 * @param id - Validated plugin identifier that callers cannot override with a path.
 * @param path - Relative object keys and zero-based positions, possibly empty.
 * @returns A new absolute path including the namespace and every validated segment.
 * @throws For non-array paths, unsafe field names and invalid positions.
 *
 * @example
 * ```ts
 * getPluginAddress("notes", []); // ["notes"]
 * getPluginAddress("notes", ["items", 0, "a.b"]); // ["notes", "items", 0, "a.b"]
 * ```
 */
export function getPluginAddress(id: string, path: PluginPath): (string | number)[] {
  if (!Array.isArray(path)) {
    throw new TypeError("Expected a plugin path array");
  }
  const address: (string | number)[] = [id];
  for (const part of path) {
    if (typeof part === "string") {
      if (isDangerousKey(part)) {
        throw new TypeError("Invalid plugin field key");
      }
    } else {
      assertValidArrayIndex(part);
    }
    address.push(part);
  }
  return address;
}

/**
 * Preserves existing shared child maps while replacing portable fields.
 *
 * Reusing a map keeps peer edits addressed to that same shared object. A new object at a
 * missing or incompatible field is attached as a fresh subtree. Arrays are replaced in
 * both modes. The caller validates all values before starting the transaction.
 *
 * @param crdt - Document factories borrowed for new maps and lists.
 * @param map - Collaborative map to reconcile in place inside the caller's transaction.
 * @param values - Validated portable fields to write, complete for a snapshot.
 * @param mode - Snapshots remove omitted fields at every depth. Patches retain them.
 * @returns Existing maps have been reconciled and missing fields removed for snapshots only.
 *
 * @example
 * ```ts
 * // Starting with { position: { x: 1, y: 2 } } in each case:
 * const values = { position: { x: 3 } };
 * crdt.transact(() => mergeMap(crdt, map, values, "patch")); // Keeps y.
 * crdt.transact(() => mergeMap(crdt, map, values, "snapshot")); // Removes y.
 * ```
 */
export function mergeMap(
  crdt: Pick<CRDTDoc, "createDetachedMap" | "createDetachedArray">,
  map: SharedMap,
  values: Record<string, PortableValue>,
  mode: "snapshot" | "patch",
): void {
  if (mode === "snapshot") {
    for (const key of [...map.keys()]) {
      if (!Object.hasOwn(values, key)) {
        map.delete(key);
      }
    }
  }
  for (const [key, value] of Object.entries(values)) {
    const current = map.get(key);
    if (isCRDTMap(current) && value && typeof value === "object" && !Array.isArray(value)) {
      mergeMap(crdt, current, value, mode);
    } else {
      map.set(key, convertPortableValueToCRDT(value, crdt));
    }
  }
}
