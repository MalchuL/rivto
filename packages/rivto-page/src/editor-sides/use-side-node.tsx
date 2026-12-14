/** React bindings scoped to the current registered side node. */
import { createContext, memo, useCallback, useContext, useMemo, useSyncExternalStore } from "react";
import type { SideNodeRegistration } from "./side-column";
import type { SideNode, SideNodeStore } from "./side-node-store";
import { ResizableSideContent } from "./resize/resizable-side-content";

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
     */
    remove(): boolean;
  };
};

const SideNodeContext = createContext<{
  readonly node: SideNode;
  readonly operations: UseSideNodeResult<Record<string, unknown>>["operations"];
} | null>(null);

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
  if (!value || value.node?.id !== id) {
    throw new Error("useSideNode requires the current registered side node ID");
  }
  return { node: value.node as SideNode<Data>, operations: value.operations };
}

/** Operations used by one registered renderer, excluding column management. */
type SideNodeContentProps = {
  readonly store: Pick<
    SideNodeStore,
    "getNode" | "subscribeNode" | "setData" | "remove" | "setNodeWidth"
  >;
  readonly id: string;
  readonly registration: SideNodeRegistration;
  readonly resizable: boolean;
};

/**
 * Subscribes one mounted renderer to its own record, including manual width changes.
 *
 * Content writes leave the ordered column snapshot unchanged. A missing record
 * or a changed type hides the old renderer until the host publishes membership.
 *
 * @param props - Host operations and the renderer selected by this column.
 * @param props.id - Node identity in the host store.
 * @param props.store - Operations borrowed for this record only.
 * @param props.registration - Matching renderer and resize policy.
 * @param props.resizable - Whether this occurrence permits individual adjustment.
 * @returns A scoped renderer with optional resize controls, or null for a missing node.
 */
export const SideNodeContent = memo(function SideNodeContent({
  store,
  id,
  registration,
  resizable,
}: SideNodeContentProps) {
  const subscribe = useCallback(
    (listener: () => void) => store.subscribeNode(id, listener),
    [store, id],
  );
  const read = useCallback(() => store.getNode(id), [store, id]);
  const node = useSyncExternalStore(subscribe, read, read);
  const operations = useMemo(
    () => ({
      setData: (key: string, value: unknown) => store.setData(id, key, value),
      remove: () => store.remove(id),
    }),
    [store, id],
  );
  const commitWidth = useCallback((width: number) => store.setNodeWidth(id, width), [store, id]);
  if (node?.type !== registration.type) {
    return null;
  }
  const Component = registration.render;
  const content = <Component id={id} />;
  return (
    <SideNodeContext.Provider value={{ node, operations }}>
      {resizable ? (
        <ResizableSideContent width={node.width} onWidthChange={commitWidth}>
          {content}
        </ResizableSideContent>
      ) : (
        content
      )}
    </SideNodeContext.Provider>
  );
});
