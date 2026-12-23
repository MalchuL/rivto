/**
 * Stores portable, namespaced plugin data for a collaborative document.
 * The manager preserves shared child-map identities during snapshot loads and
 * exposes only detached portable values.
 */
import type { CRDTDoc, CRDTObserveEvent, CRDTUndoScope } from "@chulane/crdt-doc";
import type { DocumentPluginDataManagerApi } from "../../types";
import {
  assertPortableRecord,
  isDangerousKey,
  Listeners,
  type PortableValue,
} from "@chulane/rivto-utils";
import { PluginDataImpl } from "./storage/plugin-data";
import type { PluginDataCRDT, PluginDataEvents, SharedMap } from "./storage/internal-types";
import { mergeMap, readPluginValue } from "./storage/utils";
import type { PluginData, PluginPath } from "./storage/types";

const PLUGINS_KEY = "rivto.editor.plugins";
/**
 * Owns generic, namespaced collaborative data used by document plugins.
 *
 * The manager deliberately knows nothing about any plugin schema. Object-valued
 * namespaces can be materialized as shared maps so independent records merge
 * through the active CRDT adapter instead of replacing the whole document.
 */
export class DocumentPluginDataManager implements DocumentPluginDataManagerApi {
  private readonly root: SharedMap;
  private readonly changes = new Listeners<PluginDataEvents>();
  private readonly stopObserving: () => void;
  /** Adapter roots tracked by document-owned history. */
  readonly historyScopes: readonly CRDTUndoScope[];

  /**
   * Creates a generic plugin-data owner for one document.
   *
   * All plugin views share one observer. The document owns the adapter and calls
   * destroy on this manager before releasing collaborative storage.
   *
   * @param crdt - Collaborative storage adapter supplying the root, transactions and factories.
   * @throws If the adapter cannot open or observe the plugin root.
   */
  constructor(private readonly crdt: PluginDataCRDT & Pick<CRDTDoc, "getMap">) {
    this.root = crdt.getMap(PLUGINS_KEY);
    this.historyScopes = [this.root];
    this.stopObserving = this.root.observe((events) => this.publishChanges(events));
  }

  /**
   * Binds live reads, writes and subscriptions to one plugin without creating storage.
   *
   * @param pluginId - Stable plugin namespace identifier, trimmed before use.
   * @returns A scoped view following the namespace across replacements, undo and snapshot loads.
   * @throws If the identifier is empty or unsafe in a snapshot.
   */
  getPluginData(pluginId: string): PluginData {
    return new PluginDataImpl(this.requireId(pluginId), this.root, this.crdt, this.changes);
  }

  /**
   * Copies the entire plugin root for document snapshots.
   *
   * @returns Detached data for every persisted plugin namespace, keyed by plugin ID.
   */
  getAll(): Record<string, PortableValue> {
    return readPluginValue<Record<string, PortableValue>>(this.root);
  }

  /**
   * Replaces every plugin namespace from a document snapshot.
   *
   * @param values - Portable namespace data keyed by plugin ID.
   * @returns Surviving object paths retain their shared maps, including nested fields.
   * @throws If the snapshot contains non-portable data.
   */
  load(values: Record<string, PortableValue>): void {
    assertPortableRecord(values, "pluginData");
    this.crdt.transact(() => mergeMap(this.crdt, this.root, values, "snapshot"));
  }

  /**
   * Releases the shared root observer before document storage is destroyed.
   *
   * Clear subscribers first so they stop receiving updates even if detaching fails.
   *
   * @returns Plugin views no longer receive document updates.
   * @throws If the adapter fails to detach the root observer.
   */
  destroy(): void {
    this.changes.clear();
    this.stopObserving();
  }

  /**
   * Groups one root observation by plugin ID before notifying any subscribers.
   *
   * Map events report keys on their parent. A change to a root key therefore
   * selects the whole namespace. A splice reports the list path without keys
   * because the adapter does not provide the affected range.
   *
   * @param events - Changes relative to the document plugin root for one transaction.
   * @returns Each affected plugin receives a single batch of relative paths.
   */
  private publishChanges(events: readonly CRDTObserveEvent[]): void {
    if (!this.changes.size) {
      return;
    }
    const batches = new Map<string, PluginPath[]>();
    for (const { path, keys } of events) {
      const addresses = keys.length ? keys.map((key) => [...path, key]) : [path];
      for (const [id, ...relative] of addresses) {
        if (typeof id !== "string") {
          continue;
        }
        const paths = batches.get(id) ?? [];
        paths.push(Object.freeze(relative));
        batches.set(id, paths);
      }
    }
    for (const [id, paths] of batches) {
      this.changes.emit(id, Object.freeze(paths));
    }
  }

  /**
   * Validates and normalizes one namespace identifier.
   *
   * @param pluginId - Candidate plugin namespace identifier.
   * @returns Trimmed nonempty identifier.
   * @throws If the identifier is empty or unsafe in a snapshot.
   */
  private requireId(pluginId: string): string {
    const id = pluginId.trim();
    if (isDangerousKey(id)) {
      throw new TypeError("Unsafe plugin data ID");
    }
    if (!id) {
      throw new Error("Plugin data ID is required");
    }
    return id;
  }
}
