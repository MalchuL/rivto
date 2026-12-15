/** Share canonical sibling snapshots between root rows and the trailing drop region. */
import { Listeners } from "@chulane/rivto-utils";
import {
  createContext,
  useCallback,
  useContext,
  useSyncExternalStore,
  useMemo,
  type ReactNode,
} from "react";
import type { BlockEditorBlocks } from "../../adapter/types";
import type { BlockChildPlacement } from "../components/block-layout/block-item-context";
import { useBlockEditorController } from "../hooks/use-block-editor-controller";

/** One canonical sibling list and its addressed mounted readers. */
interface BlockRootPlacementGroup {
  /** Stable placements indexed by every canonical child in this sibling list. */
  placements: Map<string, BlockChildPlacement>;
  /** Mounted placement readers indexed by canonical block ID. */
  readonly listeners: Listeners<Record<string, void>>;
  /**
   * Releases the shared model subscription after the last reader leaves.
   *
   * @returns Stops observing the canonical sibling list.
   * @throws If the model disposer fails.
   */
  release?: () => void;
}

/** Occurrence-local canonical neighbors with stable identity for unchanged roots. */
class BlockRootPlacementStore {
  private readonly groups = new Map<string | null, BlockRootPlacementGroup>();

  /**
   * Retains borrowed hierarchy reads without attaching model listeners during render.
   *
   * @param blocks - Borrowed root and child-order reads with their addressed subscriptions.
   */
  constructor(
    private readonly blocks: Pick<
      BlockEditorBlocks,
      "getRootIds" | "subscribeBlockIds" | "getBlockNode" | "subscribeBlockNode"
    >,
  ) {}

  /**
   * Reads one stable canonical placement without repeatedly reading its complete sibling list.
   *
   * @param parentId - Canonical parent, or null for the document root list.
   * @param blockId - Canonical child identity.
   * @returns Placement, or undefined when the block is absent from that sibling list.
   * @throws If the adapter cannot supply the initial sibling order.
   */
  get(parentId: string | null, blockId: string): BlockChildPlacement | undefined {
    return this.getGroup(parentId).placements.get(blockId);
  }

  /**
   * Shares one model listener among mounted siblings and releases it after their last unmount.
   *
   * Only readers whose canonical neighbors changed are notified. Subscribers
   * compare their own addressed snapshots; unchanged neighbors retain
   * identity and do not rerender when unrelated roots move. Subscription refreshes
   * the snapshot to cover changes between render and commit, including StrictMode.
   *
   * @param parentId - Canonical parent, or null for the document root list.
   * @param blockId - Child whose canonical neighbors this reader observes.
   * @param listener - React snapshot invalidation callback for that mounted child.
   * @returns Disposer releasing that listener and the unused shared model subscription.
   * @throws If the adapter fails to subscribe or read siblings, or a refresh listener fails.
   */
  subscribe = (parentId: string | null, blockId: string, listener: () => void): (() => void) => {
    const group = this.getGroup(parentId);
    const unsubscribe = group.listeners.subscribe(blockId, listener);
    if (!group.release) {
      /**
       * Refreshes only while this exact group remains current for delegated callbacks.
       *
       * @returns Current placements are published or a stale callback is ignored.
       */
      const refreshCurrentGroup = () => {
        if (this.groups.get(parentId) === group) {
          this.refresh(parentId, group);
        }
      };
      try {
        group.release =
          parentId === null
            ? this.blocks.subscribeBlockIds(refreshCurrentGroup)
            : this.blocks.subscribeBlockNode(parentId, refreshCurrentGroup);
        this.refresh(parentId, group);
      } catch (error) {
        unsubscribe();
        this.releaseGroup(parentId, group);
        throw error;
      }
    }
    return () => {
      unsubscribe();
      if (!group.listeners.size) {
        this.releaseGroup(parentId, group);
      }
    };
  };

  /**
   * Creates one detached snapshot for a canonical sibling list on its first read.
   *
   * Render-only and server reads do not attach subscriptions. An uncommitted group
   * is retained through the current task so sibling renders share its one model read,
   * then discarded. A group removed after its last unmount is recreated from current
   * model state if the view remounts. Failed initial reads never enter the cache.
   *
   * @param parentId - Canonical parent, or null for document roots.
   * @returns Stable group for this occurrence and parent identity.
   * @throws If the initial hierarchy read fails before the group is cached.
   */
  private getGroup(parentId: string | null): BlockRootPlacementGroup {
    const current = this.groups.get(parentId);
    if (current) {
      return current;
    }
    const group: BlockRootPlacementGroup = {
      placements: this.readPlacements(parentId),
      listeners: new Listeners<Record<string, void>>(),
    };
    this.groups.set(parentId, group);
    queueMicrotask(() => {
      if (this.groups.get(parentId) === group && !group.listeners.size && !group.release) {
        this.groups.delete(parentId);
      }
    });
    return group;
  }

  /**
   * Publishes actual sibling neighbors while reusing every unchanged placement object.
   *
   * Projected children share their canonical parent's subscription; display order
   * never invents a canonical parent. No DOM or geometry state enters this snapshot.
   *
   * @param parentId - Canonical parent, or null for document roots.
   * @param group - Existing occurrence-local state for that sibling list.
   * @returns Current neighbors are indexed and only changed mounted readers are notified.
   * @throws If the hierarchy read or a subscriber fails.
   */
  private refresh(parentId: string | null, group: BlockRootPlacementGroup): void {
    const previous = group.placements;
    const placements = this.readPlacements(parentId, previous);
    group.placements = placements;
    for (const blockId of group.listeners.keys()) {
      if (previous.get(blockId) !== placements.get(blockId)) {
        group.listeners.emit(blockId);
      }
    }
  }

  /**
   * Reads one sibling list and preserves placement identity for unchanged neighbors.
   *
   * The returned map is complete before its owner publishes it. A delegated read
   * failure therefore leaves neither an empty group nor a partial snapshot cached.
   *
   * @param parentId - Canonical parent, or null for document roots.
   * @param previous - Optional prior placements whose unchanged objects can be reused.
   * @returns Complete placement map for the current canonical sibling order.
   * @throws If the adapter cannot read the root list or the parent's child IDs.
   */
  private readPlacements(
    parentId: string | null,
    previous?: ReadonlyMap<string, BlockChildPlacement>,
  ): Map<string, BlockChildPlacement> {
    const siblingIds =
      parentId === null
        ? (this.blocks.getRootIds() ?? [])
        : (this.blocks.getBlockNode(parentId)?.childIds ?? []);
    const placements = new Map<string, BlockChildPlacement>();
    siblingIds.forEach((blockId, index) => {
      const previousId = siblingIds[index - 1] ?? null;
      const nextId = siblingIds[index + 1] ?? null;
      const old = previous?.get(blockId);
      placements.set(
        blockId,
        old?.previousId === previousId && old.nextId === nextId
          ? old
          : { blockId, parentId, previousId, nextId },
      );
    });
    return placements;
  }

  /**
   * Releases one shared source and removes its cached snapshot even if disposal fails.
   *
   * @param parentId - Canonical parent, or null for document roots.
   * @param group - Exact occurrence-local group whose last reader was removed.
   * @returns The delegated source is released and this exact group is no longer cached.
   * @throws If the delegated model disposer fails after local cleanup is guaranteed.
   */
  private releaseGroup(parentId: string | null, group: BlockRootPlacementGroup): void {
    const release = group.release;
    group.release = undefined;
    if (this.groups.get(parentId) === group) {
      this.groups.delete(parentId);
    }
    release?.();
  }
}

/** Actual root placement snapshots; provider identity stays stable across hierarchy moves. */
export const BlockRootPlacementContext = createContext<Pick<
  BlockRootPlacementStore,
  "get" | "subscribe"
> | null>(null);

/** Existing occurrence contents borrowing one shared canonical root subscription. */
interface BlockRootPlacementsProps {
  readonly children: ReactNode;
}

/**
 * Shares addressed canonical placements without propagating root-list changes through React context.
 *
 * Display IDs remain independent: a projected root still reads its real parent.
 * Mounted siblings share one model subscription per parent; the last unmount releases it.
 * Stable placement identity prevents unrelated roots from rendering during a sibling move.
 * Nested occurrences receive independent stores, without another DOM element.
 *
 * @param props - Existing view subtree, rendered without another DOM element.
 * @param props.children - Root items borrowing the shared canonical placements.
 * @returns An occurrence-local placement context with no persisted or geometric state.
 * @throws If outside BlockEditor or delegated model reads/subscriptions fail.
 */
export function BlockRootPlacements({ children }: BlockRootPlacementsProps) {
  const { blocks } = useBlockEditorController().adapter;
  const placements = useMemo(() => new BlockRootPlacementStore(blocks), [blocks]);
  return (
    <BlockRootPlacementContext.Provider value={placements}>
      {children}
    </BlockRootPlacementContext.Provider>
  );
}

/**
 * Observes the actual neighbors of a displayed root without requiring its DOM node.
 *
 * Document roots and projected siblings borrow the shared occurrence store. Each
 * canonical parent has one child-order subscription. React releases subscriptions
 * on identity changes and unmount; unchanged placement snapshots retain identity.
 *
 * Undefined identity disables addressed reads and subscriptions while retaining hook order.
 *
 * @param blockId - Existing displayed root, including a virtualized root; undefined for an empty trailing host.
 * @returns Canonical placement, or undefined for an empty identity, a missing placement
 * provider or a block absent from its parent's children.
 * @throws If outside an editor or delegated adapter reads fail.
 */
export function useBlockRootPlacement(
  blockId: string | undefined,
): BlockChildPlacement | undefined {
  const { blocks } = useBlockEditorController().adapter;
  const parentId = blockId === undefined ? null : (blocks.getParentId(blockId) ?? null);
  const placements = useContext(BlockRootPlacementContext);
  const subscribe = useCallback(
    (listener: () => void) => {
      if (blockId === undefined) {
        return () => {};
      }
      return placements?.subscribe(parentId, blockId, listener) ?? (() => {});
    },
    [parentId, placements, blockId],
  );
  const read = useCallback(
    () => (blockId === undefined ? undefined : placements?.get(parentId, blockId)),
    [parentId, placements, blockId],
  );
  return useSyncExternalStore(subscribe, read, read);
}
