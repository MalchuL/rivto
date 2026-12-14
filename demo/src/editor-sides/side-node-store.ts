/** Document-owned data and collaborative order behind the demo's Page columns. */
import type { DocumentModel, PluginDataChange } from "@chulane/document-model";
import {
  assertEditorSideWidth,
  isEditorSideWidth,
  type SideColumnData,
  type SideNode,
  type SideNodeStore as PageSideNodeStore,
} from "@chulane/rivto-page";
import {
  assertPortableRecord,
  isDangerousKey,
  isPortableRecord,
  Listeners,
} from "@chulane/rivto-utils";

const NAMESPACE = "editor_sides";

/** Root identities shared by every mounted occurrence of the prepared document. */
export interface SideBlockPage {
  /** Hidden root containing the visible page's blocks. */
  readonly pageRootId: string;
  /** Separate hidden root containing editable side subtrees. */
  readonly storageRootId: string;
}

/** One position in the shared list. Filtering on column and anchor yields that group's order. */
type SidePosition = {
  readonly columnId: string;
  readonly blockAnchorId: string;
  readonly id: string;
};
type NodeReference = Pick<SideNode, "id" | "type">;
type PluginData = Pick<
  DocumentModel["pluginData"],
  "get" | "set" | "getField" | "setField" | "deleteField" | "splice" | "subscribe"
>;
type SideDocument = {
  readonly pluginData: PluginData;
  readonly history: Pick<DocumentModel["history"], "batchUpdates" | "batchUpdatesWithoutHistory">;
};

/**
 * Checks the persisted order without filtering or shifting the indexes used for shared edits.
 *
 * @param value - Detached order field from a restored or remotely edited namespace.
 * @returns True when each node has a single unambiguous placement and safe map keys.
 */
function isSideOrder(value: unknown): value is SidePosition[] {
  if (!Array.isArray(value)) {
    return false;
  }
  const ids = new Set<string>();
  for (const entry of value) {
    if (!isPortableRecord(entry)) {
      return false;
    }
    const { id, columnId, blockAnchorId } = entry;
    if (
      typeof id !== "string" ||
      !id.trim() ||
      isDangerousKey(id) ||
      ids.has(id) ||
      typeof columnId !== "string" ||
      !columnId.trim() ||
      isDangerousKey(columnId) ||
      typeof blockAnchorId !== "string" ||
      !blockAnchorId.trim()
    ) {
      return false;
    }
    ids.add(id);
  }
  return true;
}

/**
 * Reads only the optional Page topology, independently of column and node data.
 *
 * @param document - Document exposing addressed plugin fields.
 * @returns Stored root identities, or undefined for missing or malformed metadata.
 */
export function readSidePage(document: {
  readonly pluginData: Pick<PluginData, "getField">;
}): SideBlockPage | undefined {
  const page = document.pluginData.getField<SideBlockPage>(NAMESPACE, "page");
  if (typeof page?.pageRootId !== "string" || typeof page.storageRootId !== "string") {
    return undefined;
  }
  return page;
}

/** One document-lifetime cache shared by mounted views and nonmounted command adapters. */
type NodeCache = {
  readonly nodes: Map<string, SideNode>;
  readonly listeners: Listeners<Record<string, void>>;
};
const caches = new WeakMap<PluginData, NodeCache>();

/**
 * Installs one addressed invalidation listener for the lifetime of the plugin manager.
 *
 * React can read twice before subscribing. The cache outlives that gap without retaining
 * any view or store instances. Document teardown releases the manager's listeners.
 *
 * @param data - Document-owned plugin fields that supply stable node snapshots.
 * @returns The existing or newly initialized cache shared by this document's views.
 */
function nodeCache(data: PluginData): NodeCache {
  const existing = caches.get(data);
  if (existing) {
    return existing;
  }
  const nodes = new Map<string, SideNode>();
  const listeners = new Listeners<Record<string, void>>();
  const cache = { nodes, listeners };
  data.subscribe(NAMESPACE, ({ paths }) => {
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
  caches.set(data, cache);
  return cache;
}

/**
 * Checks the ordered IDs and renderer names that control mounted group membership.
 *
 * @param previous - Last published snapshot of the column.
 * @param next - Fresh membership after a shared order or type edit.
 * @returns True when neither the shared width nor any anchor list changed.
 */
function sameColumn(previous: SideColumnData, next: SideColumnData): boolean {
  if (previous.width !== next.width || previous.blocks.size !== next.blocks.size) {
    return false;
  }
  for (const [anchor, items] of previous.blocks) {
    const current = next.blocks.get(anchor);
    if (
      !current ||
      items.length !== current.length ||
      items.some(
        ({ id, type }, index) => id !== current[index]!.id || type !== current[index]!.type,
      )
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Checks a namespace update before reading the column's membership.
 *
 * @param change - Relative field paths delivered together at the end of one transaction.
 * @param columnId - Host identity of the observed column.
 * @returns Whether this change can affect order, visibility, renderer or column width.
 */
function affectsColumn(change: PluginDataChange, columnId: string): boolean {
  return change.paths.some(([field, id, property]) => {
    if (field === "columns") {
      return id === undefined || id === columnId;
    }
    if (field === "nodes") {
      return property === undefined || property === "type";
    }
    return field === undefined || field === "order";
  });
}

/** Adapter for a single document's side nodes, independent of mounted Page instances. */
export class SideNodeStore implements PageSideNodeStore {
  /** Groups extension-owned edits with node creation, placement and subtree deletion. */
  readonly history: SideDocument["history"];
  private readonly pluginData: PluginData;
  private readonly onRemove?: (node: SideNode) => void;

  /**
   * Borrows a document without creating metadata or changing history during rendering.
   *
   * @param document - Owner of collaborative node data, order and history.
   * @param onRemove - Optional extension cleanup run in the same transaction before removal.
   */
  constructor(document: SideDocument, onRemove?: (node: SideNode) => void) {
    this.pluginData = document.pluginData;
    this.history = document.history;
    this.onRemove = onRemove;
  }

  /**
   * Creates the shared containers once before the document is distributed to peers.
   *
   * Repeated calls are safe once the initial write has reached the caller. If two
   * peers independently create editor_sides, each creates distinct CRDT containers
   * under the same key. On sync only one set survives, so the other peer can lose
   * its first cards or widths. When enabling sides on an existing document, let
   * one writer initialize it and sync that update before others start writing.
   *
   * One sequence serves all groups. Concurrent inserts into an empty anchor therefore
   * share an existing list even if neither peer has previously used that column.
   *
   * @returns The namespace exists without a separate entry in user undo history.
   * @throws If an existing namespace has no valid order, preserving its original contents.
   */
  prepare(): void {
    const { pluginData, history } = this;
    if (this.order(true) === undefined) {
      history.batchUpdatesWithoutHistory(() =>
        pluginData.set(NAMESPACE, { nodes: {}, columns: {}, order: [] }),
      );
    }
  }

  /**
   * Associates the page and storage roots with this document's side data.
   *
   * @param page - Root IDs validated by the owning topology setup.
   * @returns Stores the mapping together with its initial shared collections.
   * @throws If an existing namespace has no valid order, preserving its original contents.
   */
  setPage(page: SideBlockPage): void {
    this.history.batchUpdatesWithoutHistory(() => {
      this.prepare();
      this.pluginData.setField(NAMESPACE, "page", page);
    });
  }

  /**
   * Looks up a single collaborative node without serializing other records.
   *
   * @param id - Stable node identity shared between clients.
   * @returns Stable detached snapshot until the node changes, or undefined when deleted or malformed.
   * @throws If the node ID is an unsafe storage key.
   */
  getNode(id: string): SideNode | undefined {
    const { nodes } = nodeCache(this.pluginData);
    const previous = nodes.get(id);
    if (previous) {
      return previous;
    }
    const node = this.readNode(id);
    if (node) {
      nodes.set(id, node);
    }
    return node;
  }

  /**
   * Observes only one node's fields and removal, including remote edits and undo.
   *
   * @param id - Persistent node ID.
   * @param listener - Receives notification after invalidation of the cached snapshot.
   * @returns Disposer for this listener.
   */
  subscribeNode(id: string, listener: () => void): () => void {
    return nodeCache(this.pluginData).listeners.subscribe(id, listener);
  }

  /**
   * Groups the shared sequence by original block anchor for one column.
   *
   * @param columnId - Stable identity assigned by the host.
   * @returns Ordered references, including unknown types, and the optional shared width.
   * A malformed order yields no references so reads never shift the original indexes.
   * @throws If the column ID is an unsafe storage key.
   */
  getColumn(columnId: string): SideColumnData {
    const blocks = new Map<string, NodeReference[]>();
    const data = this.pluginData;
    for (const item of this.order(false) ?? []) {
      if (item.columnId !== columnId) {
        continue;
      }
      const { id, blockAnchorId } = item;
      const type = data.getField<string>(NAMESPACE, ["nodes", id, "type"]);
      if (typeof type === "string" && type.trim()) {
        const group = blocks.get(blockAnchorId) ?? [];
        group.push({ id, type });
        blocks.set(blockAnchorId, group);
      }
    }
    const width = data.getField(NAMESPACE, ["columns", columnId, "width"]);
    return isEditorSideWidth(width) ? { width, blocks } : { blocks };
  }

  /**
   * Publishes changed column membership or width while ignoring ordinary content edits.
   *
   * @param columnId - Stable identity assigned by the host.
   * @param listener - Invoked only after effective membership, renderer or width changes.
   * @returns Disposer releasing this view's namespace subscription.
   */
  subscribeColumn(columnId: string, listener: () => void): () => void {
    // Invalidate node snapshots before a view can synchronously render its changed membership.
    nodeCache(this.pluginData);
    let previous = this.getColumn(columnId);
    return this.pluginData.subscribe(NAMESPACE, (change) => {
      if (!affectsColumn(change, columnId)) {
        return;
      }
      const next = this.getColumn(columnId);
      if (!sameColumn(previous, next)) {
        previous = next;
        listener();
      }
    });
  }

  /**
   * Inserts one persistent component and its position in a single history operation.
   *
   * @param columnId - Host column selected by the command.
   * @param blockAnchorId - Stable authored block reference retained while unmounted.
   * @param index - Position in the persisted anchor group, excluding transient components.
   * @param node - Unique ID, renderer type, portable data record and optional item width.
   * @returns The node and membership can be read from this document.
   * @throws If identity, data, width, insertion index or stored order is invalid.
   */
  insert(columnId: string, blockAnchorId: string, index: number, node: SideNode): void {
    const { id, type, data, width } = node;
    if (
      [id, columnId, blockAnchorId, type].some((key) => typeof key !== "string" || !key.trim()) ||
      isDangerousKey(id) ||
      isDangerousKey(columnId)
    ) {
      throw new TypeError("Invalid side node identity");
    }
    if (width !== undefined) {
      assertEditorSideWidth(width, "Side item width");
    }
    assertPortableRecord(data, "Side node data");
    const { pluginData, history } = this;
    const order = this.order(true);
    if (
      order?.some((entry) => entry.id === id) ||
      pluginData.getField(NAMESPACE, ["nodes", id]) !== undefined
    ) {
      throw new Error("Duplicate side node ID");
    }
    const positions = order ?? [];
    const group = positions.filter(
      (entry) => entry.columnId === columnId && entry.blockAnchorId === blockAnchorId,
    );
    if (!Number.isInteger(index) || index < 0 || index > group.length) {
      throw new RangeError("Invalid side node index");
    }
    const position = index === group.length ? positions.length : positions.indexOf(group[index]!);
    // Lazy setup covers standalone comments. Shared editors must already have synced prepare().
    if (!order) {
      this.prepare();
    }
    history.batchUpdates(() => {
      pluginData.setField(
        NAMESPACE,
        ["nodes", id],
        width === undefined ? { type, data } : { type, data, width },
      );
      pluginData.splice(NAMESPACE, "order", position, 0, { columnId, blockAnchorId, id });
    });
  }

  /**
   * Removes both the referenced node and its shared position.
   *
   * @param id - Persistent component ID.
   * @returns Whether a live record was removed.
   * @throws For malformed stored order or errors during extension cleanup.
   */
  remove(id: string): boolean {
    const index = (this.order(true) ?? []).findIndex((item) => item.id === id);
    if (index < 0) {
      return false;
    }
    this.history.batchUpdates(() => this.removeAt(index, id));
    return true;
  }

  /**
   * Removes one column or anchor's content and associated subtrees in one history item.
   *
   * @param columnId - Column selected by the host.
   * @param blockAnchorId - Optional anchor restriction.
   * @returns Every matching membership and node has been removed.
   * @throws For malformed stored order or errors during extension cleanup.
   */
  clear(columnId: string, blockAnchorId?: string): void {
    const order = this.order(true) ?? [];
    this.history.batchUpdates(() => {
      for (let index = order.length - 1; index >= 0; index--) {
        const item = order[index]!;
        if (
          item.columnId === columnId &&
          (blockAnchorId === undefined || item.blockAnchorId === blockAnchorId)
        ) {
          this.removeAt(index, item.id);
        }
      }
    });
  }

  /**
   * Replaces one field in the extension-owned data map of an existing node.
   *
   * @param id - Node identity, ignored if removed.
   * @param key - Top-level field or nonempty path inside existing data maps.
   * @param value - Portable replacement value.
   * @returns Only that field has changed, preserving other peer edits.
   * @throws For invalid keys, values or non-object data.
   */
  setData(id: string, key: string | readonly string[], value: unknown): void {
    const path = typeof key === "string" ? [key] : key;
    if (!path.length) {
      throw new TypeError("Side node data field is required");
    }
    this.writeNodeField(id, ["data", ...path], value);
  }

  /**
   * Deletes one field without replacing the containing map or its other entries.
   *
   * @param id - Stable node ID.
   * @param path - Nonempty path to one extension-owned field under the data map.
   * @returns Deletes the field if it still exists.
   * @throws For invalid keys or an empty path.
   */
  deleteData(id: string, path: readonly string[]): void {
    if (!path.length) {
      throw new TypeError("Side node data field is required");
    }
    this.history.batchUpdates(() =>
      this.pluginData.deleteField(NAMESPACE, ["nodes", id, "data", ...path]),
    );
  }

  /**
   * Persists an individual width independently of the component's content.
   *
   * @param id - Node to resize, ignored after deletion.
   * @param width - Preferred width in CSS pixels.
   * @returns Commits the changed width in one history operation.
   * @throws For an invalid preferred width.
   */
  setNodeWidth(id: string, width: number): void {
    assertEditorSideWidth(width, "Side item width");
    this.writeNodeField(id, ["width"], width);
  }

  /**
   * Persists a shared column preference independently of individual nodes.
   *
   * @param columnId - Stable column ID.
   * @param width - Preferred width in CSS pixels.
   * @returns Commits a changed preference in one history operation.
   * @throws For an invalid preferred width or unsafe column ID.
   */
  setColumnWidth(columnId: string, width: number): void {
    assertEditorSideWidth(width, "Side column width");
    if (!columnId.trim()) {
      throw new TypeError("Side column ID is required");
    }
    const { pluginData, history } = this;
    if (pluginData.getField(NAMESPACE, ["columns", columnId, "width"]) === width) {
      return;
    }
    // A resize can be the first write even without cards. The same prepare() rule applies.
    if (pluginData.getField(NAMESPACE, "columns") === undefined) {
      this.prepare();
    }
    history.batchUpdates(() => pluginData.setField(NAMESPACE, ["columns", columnId], { width }));
  }

  /**
   * Writes a single shared field without recreating a concurrently removed node.
   *
   * @param id - Persistent node identity.
   * @param path - Nested map path inside that node.
   * @param value - Portable replacement for this field alone.
   * @returns The requested field changed unless the node was missing or the value identical.
   * @throws For unsupported values, unsafe paths or missing parent maps.
   */
  private writeNodeField(id: string, path: readonly string[], value: unknown): void {
    const { pluginData, history } = this;
    const field = ["nodes", id, ...path];
    if (
      pluginData.getField(NAMESPACE, ["nodes", id, "type"]) === undefined ||
      (value !== undefined && pluginData.getField(NAMESPACE, field) === value)
    ) {
      return;
    }
    history.batchUpdates(() => pluginData.setField(NAMESPACE, field, value));
  }

  /**
   * Reads the current record directly, including writes inside an active history batch.
   *
   * @param id - Stable node key, kept outside the persisted payload.
   * @returns A detached node when present with a renderer type and data.
   */
  private readNode(id: string): SideNode | undefined {
    const node = this.pluginData.getField<Omit<SideNode, "id">>(NAMESPACE, ["nodes", id]);
    if (typeof node?.type !== "string" || !node.type.trim() || !isPortableRecord(node.data)) {
      return undefined;
    }
    const { type, data, width } = node;
    return isEditorSideWidth(width) ? { id, type, data, width } : { id, type, data };
  }

  /**
   * Reads the position list without touching payloads or page topology.
   *
   * @param forWrite - Reject broken membership before mutating any data or running cleanup.
   * @returns Ordered memberships, or undefined before preparation and for malformed reads.
   * @throws When a write targets a namespace with a missing or malformed order field.
   */
  private order(forWrite: boolean): SidePosition[] | undefined {
    const order = this.pluginData.getField(NAMESPACE, "order");
    if (isSideOrder(order)) {
      return order;
    }
    if (forWrite && (order !== undefined || this.pluginData.get(NAMESPACE) !== undefined)) {
      throw new TypeError("Invalid side node order");
    }
    return undefined;
  }

  /**
   * Releases extension-owned content and the two stored entries for a single node.
   *
   * @param index - Current shared list index, visited in descending order when clearing.
   * @param id - Node ID at that index.
   * @returns Removes content and placement inside the caller's batch.
   * @throws For malformed stored order or errors during extension cleanup.
   */
  private removeAt(index: number, id: string): void {
    const node = this.readNode(id);
    if (node) {
      this.onRemove?.(node);
    }
    this.pluginData.splice(NAMESPACE, "order", index, 1);
    this.pluginData.deleteField(NAMESPACE, ["nodes", id]);
  }
}
