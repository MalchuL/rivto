/** Host storage contracts used by Page without depending on a document implementation. */

/** A detached snapshot of one persistent node, independent of its position in a column. */
export interface SideNode<Data = unknown> {
  /** Stable document identity supplied by the layout's ID generator. */
  readonly id: string;
  /** Name resolved against the registrations of the column displaying this node. */
  readonly type: string;
  /** Extension-owned data. The renderer is responsible for interpreting its shape. */
  readonly data: Data;
  /** Optional manual width in CSS pixels, separate from the node's application data. */
  readonly width?: number;
}

/** Membership and shared width read without subscribing to any individual payload. */
export interface SideColumnData {
  /** Manually resized width in CSS pixels, when this column has a saved preference. */
  readonly width?: number;
  /** Ordered references per anchor, including nodes whose renderers are currently missing. */
  readonly blocks: ReadonlyMap<string, readonly Pick<SideNode, "id" | "type">[]>;
}

/** Operations borrowed by a Page and its mounted side nodes from the owning host. */
export interface SideNodeStore {
  /**
   * Reads membership and shared width for a single column.
   *
   * @param columnId - Stable column identity chosen by the host.
   * @returns Current column data with empty blocks for a previously unused column.
   */
  getColumn(columnId: string): SideColumnData;
  /**
   * Observes changes to membership, order, renderer types and column width.
   *
   * @param columnId - Stable column identity in this store.
   * @param listener - Called after a new column snapshot is available, excluding payload edits.
   * @returns A disposer removing this subscription.
   */
  subscribeColumn(columnId: string, listener: () => void): () => void;
  /**
   * Reads a detached snapshot suitable for React's external store hook.
   *
   * @param id - Stable node identity.
   * @returns The same snapshot until that node changes, or undefined if missing.
   */
  getNode(id: string): SideNode | undefined;
  /**
   * Observes one node's content, individual width and removal.
   *
   * @param id - Stable node identity.
   * @param listener - Called after a new snapshot for this node is available.
   * @returns A disposer removing this subscription.
   */
  subscribeNode(id: string, listener: () => void): () => void;
  /**
   * Stores one association and inserts its ID into the ordered anchor list.
   *
   * @param columnId - Destination column.
   * @param blockAnchorId - Original block identity retained through virtual unmounts.
   * @param index - Position in the persisted list, excluding transient React nodes.
   * @param node - New data and unique ID supplied by the host's layout.
   * @returns The node and its membership are available to subsequent reads.
   * @throws If persistence rejects the identity, order or payload.
   */
  insert(columnId: string, blockAnchorId: string, index: number, node: SideNode): void;
  /**
   * Removes a node and its membership through the host's deletion policy.
   *
   * @param id - Stable node identity.
   * @returns False for an already missing node.
   */
  remove(id: string): boolean;
  /**
   * Removes nodes from one anchor or the entire column using the host's deletion policy.
   *
   * @param columnId - Column whose stored items should be cleared.
   * @param blockAnchorId - Optional restriction to one anchor's list.
   * @returns The selected persistent content has been removed.
   */
  clear(columnId: string, blockAnchorId?: string): void;
  /**
   * Writes one application data field without replacing independent sibling fields.
   *
   * @param id - Stable node identity.
   * @param key - Top-level field selected by the extension.
   * @param value - Replacement field value accepted by the host.
   * @returns Updates the field while the node exists.
   * @throws If the host rejects the field or value.
   */
  setData(id: string, key: string, value: unknown): void;
  /**
   * Commits a single item's resize independently of its application data.
   *
   * @param id - Stable node identity.
   * @param width - Preferred width in CSS pixels.
   * @returns Updates the saved preference while the node exists.
   */
  setNodeWidth(id: string, width: number): void;
  /**
   * Commits a shared column width without overwriting individual preferences.
   *
   * @param columnId - Column identity shared by views of the same store.
   * @param width - Preferred width in CSS pixels.
   * @returns Updates the saved column preference.
   */
  setColumnWidth(columnId: string, width: number): void;
}
