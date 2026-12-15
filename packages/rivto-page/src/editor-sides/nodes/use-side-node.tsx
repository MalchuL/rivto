/** React bindings scoped to the current registered side node. */
import { createContext, memo, useCallback, useContext, useMemo, useSyncExternalStore } from "react";
import type { SideNodeRegistration } from "../types";
import type { SideNode, SideNodeStore } from "./side-node-store";

/** A detached view and field-level mutations bound to one node ID. */
export type UseSideNodeResult<Data> = {
  /** Current host snapshot, or undefined if the node disappeared. */
  readonly node: SideNode<Data> | undefined;
  /** Operations read the current host state when invoked. */
  readonly operations: {
    /**
     * Updates one named field in this node's data.
     *
     * @param key - Top-level field owned by this renderer.
     * @param value - New value accepted by the host for that field.
     * @returns Commits the field change while the node exists.
     * @throws If the host rejects the field or value.
     */
    setData<Key extends keyof Data & string>(key: Key, value: Data[Key]): void;
    /**
     * Removes this node and its membership through the owning host.
     *
     * @returns False if the node was already removed.
     * @throws If the host rejects deletion of this node.
     */
    remove(): boolean;
  };
};

/** The provider only mounts while the record exists and matches the renderer. */
type SideNodeContextValue = {
  readonly node: SideNode;
  readonly operations: UseSideNodeResult<Record<string, unknown>>["operations"];
};

const SideNodeContext = createContext<SideNodeContextValue | null>(null);

/**
 * Reads the current registered node and its ID-bound operations.
 *
 * The surrounding frame subscribes only to this node. Data is supplied by the
 * host. The generic parameter describes its expected shape without validating it.
 *
 * @param id - Stable identity passed to the registered renderer.
 * @returns The detached node snapshot and operations for this identity.
 * @throws If called outside the matching registered component.
 */
export function useSideNode<Data = Record<string, unknown>>(id: string): UseSideNodeResult<Data> {
  const value = useContext(SideNodeContext);
  if (!value || value.node.id !== id) {
    throw new Error("useSideNode requires the current registered side node ID");
  }
  return { node: value.node as SideNode<Data>, operations: value.operations };
}

/** Operations used by one registered renderer, excluding column management. */
type SideNodeContentProps = {
  readonly store: Pick<SideNodeStore, "getNode" | "subscribeNode" | "setData" | "remove">;
  readonly id: string;
  readonly registration: SideNodeRegistration;
};

/**
 * Subscribes one mounted renderer to its own record, including remote changes.
 *
 * Content writes leave the ordered column snapshot unchanged. A missing record
 * or a changed type hides the old renderer until the host publishes membership.
 *
 * @param props - Host operations and the renderer selected by this column.
 * @param props.id - Node identity in the host store.
 * @param props.store - Operations borrowed for this record only.
 * @param props.registration - Matching renderer for this node type.
 * @returns A scoped renderer bound to the current node, or null for a missing or retyped node.
 * @throws If the host fails to read the record or subscribe to changes.
 */
export const SideNodeContent = memo(function SideNodeContent({
  store,
  id,
  registration,
}: SideNodeContentProps) {
  const subscribe = useCallback(
    (listener: () => void) => store.subscribeNode(id, listener),
    [store, id],
  );
  const read = useCallback(() => store.getNode(id), [store, id]);
  const node = useSyncExternalStore(subscribe, read, read);
  const operations = useMemo(
    () => ({
      /**
       * Delegates a field edit to the current node's host without replacing sibling fields.
       *
       * @param key - Top-level field selected by the renderer.
       * @param value - Replacement value for that field.
       * @returns Applies the host's edit policy for this node ID.
       * @throws If the host rejects the field or value.
       */
      setData: (key: string, value: unknown) => store.setData(id, key, value),
      /**
       * Asks the host to remove this record and its membership.
       *
       * @returns False when the record is already absent.
       * @throws If the host rejects deletion.
       */
      remove: () => store.remove(id),
    }),
    [store, id],
  );
  if (node?.type !== registration.type) {
    return null;
  }
  const Component = registration.render;
  return (
    <SideNodeContext.Provider value={{ node, operations }}>
      <Component id={id} />
    </SideNodeContext.Provider>
  );
});
