/** Internal document storage and observation contracts borrowed by plugin views. */
import type { CRDTDoc, CRDTMap, CRDTObserveEvent, CRDTType } from "@chulane/crdt-doc";
import type { Listeners } from "@chulane/rivto-utils";

/**
 * Shared map backing the root keyed by plugin ID, a namespace or a nested object.
 * The root is also the plugin manager’s history scope.
 *
 * The document owns these live containers. Only storage code accesses them directly. A
 * plugin reads detached values and sends edits through PluginData.
 */
export type SharedMap = CRDTMap<Record<string, CRDTType>>;

/** Transaction and container factories for writes to this document. */
export type PluginDataCRDT = Pick<
  CRDTDoc,
  "transact" | "createDetachedMap" | "createDetachedArray"
>;

/** Events emitted by the manager for all plugin namespaces in the document. */
export type PluginDataEvents = {
  /** Batch of changes relative to the shared root, filtered by each subscriber. */
  change: readonly CRDTObserveEvent[];
};

/**
 * Subscription access borrowed from the plugin manager for the document's lifetime.
 *
 * All namespaces share a single root observer. The manager releases it on destruction.
 * Individual plugin views can register listeners and release only their own subscriptions.
 */
export type PluginDataChanges = Pick<Listeners<PluginDataEvents>, "subscribe">;
