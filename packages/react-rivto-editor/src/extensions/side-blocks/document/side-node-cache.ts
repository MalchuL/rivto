/** Shares stable React snapshots between adapters borrowing the same document. */
import type { DocumentModel } from "@chulane/document-model";
import type { SideNode } from "@chulane/rivto-page";
import { Listeners } from "@chulane/rivto-utils";
import { SIDE_LAYOUT_PLUGIN_ID } from "./constants";

/** The plugin manager is both the document identity and the source of invalidations. */
type NodeSubscriptions = Pick<DocumentModel["pluginData"], "subscribe">;

/** One document-lifetime cache shared by mounted views and nonmounted command adapters. */
type SideNodeCache = {
  readonly nodes: Map<string, SideNode>;
  readonly listeners: Listeners<Record<string, void>>;
};
const documentCaches = new WeakMap<NodeSubscriptions, SideNodeCache>();

/**
 * Installs one addressed invalidation listener for the lifetime of the plugin manager.
 *
 * React can read twice before subscribing. The cache outlives that gap without retaining
 * any view or store instances. Document teardown releases the manager's listeners.
 *
 * @param pluginData - Document-owned plugin fields that supply stable node snapshots.
 * @returns The existing or newly initialized cache shared by this document's views.
 */
export function getSideNodeCache(pluginData: NodeSubscriptions): SideNodeCache {
  const existing = documentCaches.get(pluginData);
  if (existing) {
    return existing;
  }
  const nodes = new Map<string, SideNode>();
  const listeners = new Listeners<Record<string, void>>();
  const cache = { nodes, listeners };
  pluginData.subscribe(SIDE_LAYOUT_PLUGIN_ID, ({ paths }) => {
    const changed = new Set<string>();
    for (const [field, id] of paths) {
      if (field === undefined || (field === "nodes" && id === undefined)) {
        nodes.clear();
        for (const key of listeners.keys()) {
          changed.add(key);
        }
      } else if (field === "nodes" && typeof id === "string") {
        nodes.delete(id);
        changed.add(id);
      }
    }
    for (const id of changed) {
      listeners.emit(id);
    }
  });
  documentCaches.set(pluginData, cache);
  return cache;
}
