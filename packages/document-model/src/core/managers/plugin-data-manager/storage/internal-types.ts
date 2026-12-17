/** Internal document storage and observation contracts borrowed by plugin views. */
import type { CRDTDoc, CRDTMap, CRDTType } from "@chulane/crdt-doc";
import type { Listeners } from "@chulane/rivto-utils";
import type { PluginPath } from "./types";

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

/**
 * One event channel per plugin ID, shared by every view of the same namespace.
 * Each batch contains paths relative to that plugin, without CRDT adapter objects.
 */
export type PluginDataEvents = Record<string, readonly PluginPath[]>;

/**
 * Subscription access borrowed from the plugin manager for the document's lifetime.
 *
 * All namespaces share a single root observer. The manager releases it on destruction.
 * Individual plugin views can register listeners and release only their own subscriptions.
 */
export type PluginDataChanges = Pick<Listeners<PluginDataEvents>, "subscribe">;
