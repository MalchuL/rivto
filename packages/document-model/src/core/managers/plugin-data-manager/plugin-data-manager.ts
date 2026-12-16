/**
 * Stores portable, namespaced plugin data for a collaborative document.
 * The manager preserves shared child-map identities during snapshot loads and
 * exposes only detached portable values.
 */
import type { CRDTDoc, CRDTUndoScope, CRDTObserveEvent } from "@chulane/crdt-doc";
import type { DocumentPluginDataManagerApi } from "../../types";
import {
  assertPortableRecord,
  isDangerousKey,
  Listeners,
  type PortableValue,
} from "@chulane/rivto-utils";
import { PluginDataImpl } from "./storage/plugin-data";
import type { PluginData, PluginStorage } from "./storage/types";
import { mergeMap, readPluginValue } from "./storage/utils";

const PLUGINS_KEY = "rivto.editor.plugins";
/**
 * Owns generic, namespaced collaborative data used by document plugins.
 *
 * The manager deliberately knows nothing about any plugin schema. Object-valued
 * namespaces can be materialized as shared maps so independent records merge
 * through the active CRDT adapter instead of replacing the whole document.
 */
export class DocumentPluginDataManager implements DocumentPluginDataManagerApi {
  private readonly storage: PluginStorage;
  private readonly stopObserving: () => void;
  /** Adapter roots tracked by document-owned history. */
  readonly historyScopes: readonly CRDTUndoScope[];

  /**
   * Creates a generic plugin-data owner for one document.
   *
   * @param crdt - Collaborative storage adapter.
   */
  constructor(crdt: CRDTDoc) {
    const root = crdt.getMap(PLUGINS_KEY);
    const changes = new Listeners<{ change: readonly CRDTObserveEvent[] }>();
    this.storage = { root, crdt, changes };
    this.historyScopes = [root];
    const unsubscribe = root.observe((events) => changes.emit("change", events));
    this.stopObserving = () => {
      changes.clear();
      unsubscribe();
    };
  }

  /**
   * Binds live reads, writes and subscriptions to one plugin without creating storage.
   *
   * @param pluginId - Stable plugin namespace identifier, trimmed before use.
   * @returns A scoped view following the namespace across replacements, undo and snapshot loads.
   * @throws If the identifier is empty or unsafe in a snapshot.
   */
  getPluginData(pluginId: string): PluginData {
    return new PluginDataImpl(this.requireId(pluginId), this.storage);
  }

  /** @returns Detached data for every persisted plugin namespace. */
  getAll(): Record<string, PortableValue> {
    return readPluginValue<Record<string, PortableValue>>(this.storage.root);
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
    this.storage.crdt.transact(() =>
      mergeMap(this.storage.crdt, this.storage.root, values, "snapshot"),
    );
  }

  /**
   * Releases the shared root observer before document storage is destroyed.
   *
   * @returns Plugin views no longer receive document updates.
   */
  destroy(): void {
    this.stopObserving();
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
