/**
 * Stores portable, namespaced plugin data for a collaborative document.
 * The manager preserves shared child-map identities during snapshot loads and
 * exposes only detached portable values.
 */
import type {
  CRDTType,
  CRDTDoc,
  CRDTMap,
  CRDTUndoScope,
  CRDTObserveEvent,
} from "@chulane/crdt-doc";
import type { DocumentPluginDataManagerApi, PluginDataChange } from "../../types";
import {
  assertPortableRecord,
  assertPortableValue,
  isDangerousKey,
  isPlainRecord,
  Listeners,
  type PortableValue,
} from "@chulane/rivto-utils";
import { clone, isCRDTMap, isCRDTArray } from "../../utils";

/** Collaborative root shared by every plugin namespace in this document. */
const PLUGINS_KEY = "rivto.editor.plugins";
type PluginMap = CRDTMap<Record<string, CRDTType>>;

/**
 * Owns generic, namespaced collaborative data used by document plugins.
 *
 * The manager deliberately knows nothing about any plugin schema. Object-valued
 * namespaces are materialized as shared maps and arrays so independent records
 * and concurrent inserts merge through the active CRDT adapter. Create shared
 * parent structures once before distributing the document to collaborating peers.
 */
export class DocumentPluginDataManager implements DocumentPluginDataManagerApi {
  private readonly root: PluginMap;
  private readonly namespaceListeners = new Listeners<Record<string, PluginDataChange>>();
  private readonly changedIdListeners = new Listeners<{ changed: readonly string[] }>();
  private readonly unobserve: () => void;
  /** Adapter roots tracked by document-owned history. */
  readonly historyScopes: readonly CRDTUndoScope[];

  /**
   * Creates a generic plugin-data owner for one document.
   *
   * The model releases the deep observer on destruction, even when the host
   * retains the adapter. History borrows the same root for all nested edits.
   *
   * @param crdt - Collaborative storage adapter.
   * @throws If the adapter cannot open or observe the plugin root.
   */
  constructor(private readonly crdt: CRDTDoc) {
    this.root = crdt.getMap<Record<string, CRDTType>>(PLUGINS_KEY);
    this.historyScopes = [this.root];
    this.unobserve = this.root.observe((events) => this.publish(events));
  }

  /**
   * Observes the namespace IDs touched by each plugin transaction.
   *
   * @param listener - Receives affected IDs once each, including deleted namespaces.
   * @returns Disposer for this listener. Other document changes do not invoke it.
   */
  subscribeChanges(listener: (pluginIds: readonly string[]) => void): () => void {
    return this.changedIdListeners.subscribe("changed", listener);
  }

  /**
   * Disconnects the deep observer before the document releases collaborative storage.
   *
   * @returns No namespace or field subscribers remain attached.
   * @throws Propagates adapter cleanup errors after releasing the subscriber sets.
   */
  destroy(): void {
    this.namespaceListeners.clear();
    this.changedIdListeners.clear();
    this.unobserve();
  }

  /**
   * Subscribes to one namespace even while it has no stored value.
   *
   * @param pluginId - Stable plugin namespace identifier.
   * @param listener - Receives the changed namespace and relative paths once per transaction.
   * @returns Disposer releasing this listener without affecting other namespaces.
   * @throws If the plugin ID is invalid.
   */
  subscribe(pluginId: string, listener: (change: PluginDataChange) => void): () => void {
    return this.namespaceListeners.subscribe(this.requireId(pluginId), listener);
  }

  /**
   * Reads a detached plugin namespace.
   *
   * @param pluginId - Stable plugin namespace identifier.
   * @returns Detached namespace data, or undefined when absent.
   * @throws If the plugin ID is invalid.
   */
  get<Value = unknown>(pluginId: string): Value | undefined {
    return this.detachValue<Value>(this.root.get(this.requireId(pluginId)));
  }

  /**
   * Replaces one plugin namespace without touching unrelated plugins.
   *
   * @param pluginId - Stable plugin namespace identifier.
   * @param value - Serializable namespace value.
   * @returns Stores the new namespace and its nested shared containers.
   * @throws If the plugin ID or value is invalid.
   */
  set(pluginId: string, value: unknown): void {
    assertPortableValue(value, "pluginData");
    const id = this.requireId(pluginId);
    this.crdt.transact(() => this.root.set(id, this.toSharedValue(value)));
  }

  /**
   * Reads one detached field from an object-valued namespace.
   *
   * @param pluginId - Stable plugin namespace identifier.
   * @param key - Field name inside the namespace or a nested map path.
   * @returns Detached field value, or undefined when absent.
   * @throws If the plugin ID or path is invalid.
   */
  getField<Value = unknown>(pluginId: string, key: string | readonly string[]): Value | undefined {
    return this.detachValue<Value>(
      this.lookupField(this.requireId(pluginId), this.requirePath(key)),
    );
  }

  /**
   * Sets one portable field while preserving independently collaborative siblings.
   *
   * A direct field creates an absent namespace. Nested writes require existing
   * parent maps so a late edit cannot recreate a deleted ancestor.
   *
   * @param pluginId - Stable plugin namespace identifier.
   * @param key - Field name inside the namespace or a path through existing nested maps.
   * @param value - Portable field value.
   * @returns The shared parent now contains the supplied portable field.
   * @throws If the path, its parent, or the value is invalid.
   */
  setField(pluginId: string, key: string | readonly string[], value: unknown): void {
    assertPortableValue(value, "pluginData");
    const id = this.requireId(pluginId);
    const path = this.requirePath(key);
    this.crdt.transact(() => {
      const parent =
        path.length === 1 ? this.requireMap(id) : this.lookupField(id, path.slice(0, -1));
      if (!isCRDTMap(parent)) {
        throw new Error("Missing shared plugin field parent");
      }
      parent.set(path.at(-1)!, this.toSharedValue(value));
    });
  }

  /**
   * Deletes one field without replacing sibling values.
   *
   * @param pluginId - Stable plugin namespace identifier.
   * @param key - Field name inside the namespace or a nested map path.
   * @returns Whether the field existed.
   * @throws If the plugin ID or path is invalid.
   */
  deleteField(pluginId: string, key: string | readonly string[]): boolean {
    const id = this.requireId(pluginId);
    const path = this.requirePath(key);
    const field = path.at(-1)!;
    const parent = this.lookupField(id, path.slice(0, -1));
    if (isCRDTMap(parent) && parent.has(field)) {
      this.crdt.transact(() => parent.delete(field));
      return true;
    }
    return false;
  }

  /**
   * Edits a shared list in place, retaining concurrent insertions from peers.
   *
   * @param pluginId - Stable plugin namespace identifier.
   * @param key - Field name or path through existing nested maps.
   * @param index - Integer position between zero and list length inclusive.
   * @param deleteCount - Number of existing entries to remove from this position.
   * @param items - Portable entries to insert in the same transaction.
   * @returns The validated changes have been applied to the existing shared array.
   * @throws If the path, range, or any supplied entry is invalid.
   */
  splice(
    pluginId: string,
    key: string | readonly string[],
    index: number,
    deleteCount: number,
    ...items: unknown[]
  ): void {
    const list = this.lookupField(this.requireId(pluginId), this.requirePath(key));
    if (!isCRDTArray(list)) {
      throw new TypeError("Plugin field is not a shared array");
    }
    if (
      !Number.isInteger(index) ||
      !Number.isInteger(deleteCount) ||
      index < 0 ||
      deleteCount < 0 ||
      index + deleteCount > list.length
    ) {
      throw new RangeError("Invalid plugin list range");
    }
    const entries = items.map((item) => {
      assertPortableValue(item, "pluginData");
      return this.toSharedValue(item);
    });
    this.crdt.transact(() => {
      if (deleteCount) {
        list.delete(index, deleteCount);
      }
      if (entries.length) {
        list.insert(index, ...entries);
      }
    });
  }

  /**
   * Removes one namespace.
   *
   * @param pluginId - Stable plugin namespace identifier.
   * @returns Whether a namespace existed.
   * @throws If the plugin ID is invalid.
   */
  delete(pluginId: string): boolean {
    const id = this.requireId(pluginId);
    const existed = this.root.has(id);
    if (existed) {
      this.crdt.transact(() => this.root.delete(id));
    }
    return existed;
  }

  /**
   * Reads portable values for all stored namespaces.
   *
   * @returns Detached data for every persisted plugin namespace.
   */
  getAll(): Record<string, unknown> {
    return clone(this.root.toObject());
  }

  /**
   * Replaces every plugin namespace from a document snapshot.
   *
   * @param values - Portable namespace data keyed by plugin ID.
   * @returns Reconciles existing maps and attaches missing nested maps and lists.
   * @throws If the snapshot is not a portable record.
   */
  load(values: Record<string, unknown>): void {
    assertPortableRecord(values, "pluginData");
    this.crdt.transact(() => this.reconcileMap(this.root, values));
  }

  /**
   * Expands deep map changes into paths relative to each affected namespace.
   *
   * @param events - Nested events for one transaction, including remote and undo writes.
   * @returns Each affected namespace is published once, with list changes pointing to the list.
   * @throws Propagates listener errors.
   */
  private publish(events: readonly CRDTObserveEvent[]): void {
    if (!this.namespaceListeners.size && !this.changedIdListeners.size) {
      return;
    }
    const changes = new Map<string, (readonly (string | number)[])[]>();
    for (const { path, keys } of events) {
      const paths = keys.length ? keys.map((key) => [...path, key]) : [path];
      for (const [id, ...relative] of paths) {
        if (typeof id === "string") {
          const fields = changes.get(id) ?? [];
          fields.push(relative);
          changes.set(id, fields);
        }
      }
    }
    for (const [pluginId, paths] of changes) {
      this.namespaceListeners.emit(pluginId, { pluginId, paths });
    }
    if (this.changedIdListeners.size) {
      this.changedIdListeners.emit("changed", [...changes.keys()]);
    }
  }

  /**
   * Detaches a map, array or primitive before returning a public read.
   *
   * @param value - Raw field read from the addressed container, or undefined for absence.
   * @returns A detached portable value interpreted by the caller, or undefined when absent.
   */
  private detachValue<Value>(value: unknown): Value | undefined {
    if (isCRDTMap(value)) {
      return clone(value.toObject()) as Value;
    }
    if (isCRDTArray(value)) {
      return clone(value.toArray()) as Value;
    }
    return clone(value) as Value | undefined;
  }

  /**
   * Converts validated portable values to collaborative storage recursively.
   *
   * @param value - Portable value with no unsupported record keys or cycles.
   * @returns Detached shared containers or the original immutable primitive.
   */
  private toSharedValue(value: PortableValue): CRDTType {
    if (value === null || typeof value !== "object") {
      return value;
    }
    if (Array.isArray(value)) {
      const list = this.crdt.createDetachedArray();
      for (const item of value) {
        list.push(this.toSharedValue(item));
      }
      return list;
    }
    const map = this.crdt.createDetachedMap();
    for (const [key, field] of Object.entries(value)) {
      map.set(key, this.toSharedValue(field));
    }
    return map;
  }

  /**
   * Reads only the requested branch without serializing its siblings.
   *
   * @param id - Validated namespace identifier.
   * @param path - Nested map keys, empty for the namespace itself.
   * @returns Shared field or undefined for an absent or non-map ancestor.
   */
  private lookupField(id: string, path: readonly string[]): unknown {
    let current: unknown = this.root.get(id);
    for (const key of path) {
      if (isCRDTMap(current)) {
        current = current.get(key);
      } else if (
        current &&
        typeof current === "object" &&
        isPlainRecord(current) &&
        Object.hasOwn(current, key)
      ) {
        current = (current as Record<string, unknown>)[key];
      } else {
        return undefined;
      }
    }
    return current;
  }

  /**
   * Rejects empty paths and prototype-polluting keys before storage access.
   *
   * @param key - A literal field name or a nonempty sequence of names.
   * @returns Existing path or a singleton sequence for a direct field.
   * @throws If the path is empty or a key would be unsafe in snapshots.
   */
  private requirePath(key: string | readonly string[]): readonly string[] {
    const path = typeof key === "string" ? [key] : key;
    if (!path.length || path.some((part) => typeof part !== "string" || isDangerousKey(part))) {
      throw new TypeError("Invalid plugin data path");
    }
    return path;
  }

  /**
   * Materializes an object namespace as an internal collaborative map.
   *
   * @param id - Validated namespace identifier.
   * @returns Attached collaborative namespace map.
   * @throws If an existing namespace cannot contain fields.
   */
  private requireMap(id: string): PluginMap {
    const current = this.root.get(id);
    if (isCRDTMap(current)) {
      return current;
    }
    if (current !== undefined) {
      assertPortableRecord(current, "pluginData");
    }
    const map = this.crdt.createDetachedMap();
    for (const [key, value] of Object.entries(current ?? {})) {
      map.set(key, this.toSharedValue(value));
    }
    this.root.set(id, map);
    return map;
  }

  /**
   * Validates and normalizes one namespace identifier.
   *
   * @param pluginId - Candidate plugin namespace identifier.
   * @returns Trimmed nonempty identifier.
   * @throws If the namespace is blank or unsafe in a portable record.
   */
  private requireId(pluginId: string): string {
    const id = pluginId.trim();
    if (!id || isDangerousKey(id)) {
      throw new Error("Plugin data ID is required and must be safe");
    }
    return id;
  }

  /**
   * Preserves existing shared child maps while replacing portable fields.
   *
   * @param map - Collaborative map to reconcile in place.
   * @param values - Complete portable fields that should remain after reconciliation.
   * @returns Unlisted entries have been removed and replaced fields are shared.
   */
  private reconcileMap(map: PluginMap, values: Record<string, PortableValue>): void {
    for (const key of map.keys()) {
      if (!Object.hasOwn(values, key)) {
        map.delete(key);
      }
    }
    for (const [key, value] of Object.entries(values)) {
      const current = map.get(key);
      if (isCRDTMap(current) && value && typeof value === "object" && !Array.isArray(value)) {
        this.reconcileMap(current, value);
      } else {
        map.set(key, this.toSharedValue(value));
      }
    }
  }
}
