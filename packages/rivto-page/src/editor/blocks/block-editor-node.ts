import type { BlockEditorNodeApi } from "./block-editor-node-api";
import type { BlockStyle } from "../../adapter/block-style";
import type {
  BlockEditorBlocks,
  BlockEditorNodePatch,
  BlockEditorNodeSnapshot,
  BlockListType,
} from "../../adapter/types";

/** Reads and writes the snapshot of a single host node. */
type BlockNodeSource = Pick<BlockEditorBlocks, "getBlockNode" | "updateBlockNode">;

/** Stable ID-bound access to live host snapshots, commands, and addressed subscriptions. */
export class BlockEditorNode implements BlockEditorNodeApi {
  private blocks: BlockNodeSource | undefined;

  /**
   * Binds a node to a host source without reading, copying data, or subscribing.
   *
   * Obtain cached instances through BlockEditorController.getNode. The controller
   * owns their destruction; renderers and hooks borrow them.
   *
   * @param id - Stable identity, including a currently missing node to observe.
   * @param blocks - Bounded host source retained until this node is destroyed.
   * @param subscribeToBlock - Registers an addressed subscription with its lifecycle owner.
   */
  constructor(
    readonly id: string,
    blocks: BlockNodeSource,
    private subscribeToBlock: ((id: string, listener: () => void) => () => void) | undefined,
  ) {
    this.blocks = blocks;
  }

  /**
   * Reads the currently resolved renderer type without caching another snapshot.
   *
   * @returns Current type, or undefined for a missing/outside/destroyed node.
   * @throws Propagates host read failures.
   */
  get type(): string | undefined {
    return this.getSnapshot()?.type;
  }

  /**
   * Reads the host's stable direct child list without traversing descendants.
   *
   * @returns Current child IDs, or undefined for a missing/outside/destroyed node.
   * @throws Propagates host read failures.
   */
  get childIds(): readonly string[] | undefined {
    return this.getSnapshot()?.childIds;
  }

  /**
   * Reads list decoration independently of the block's content renderer type.
   *
   * @returns Current list mode, or undefined when absent or unavailable.
   * @throws Propagates host read failures.
   */
  get listType(): BlockListType | undefined {
    return this.getSnapshot()?.listType;
  }

  /**
   * Reads the current whole-block checkbox state.
   *
   * @returns Host checkbox value, or undefined when absent or unavailable.
   * @throws Propagates host read failures.
   */
  get checked(): boolean | undefined {
    return this.getSnapshot()?.checked;
  }

  /**
   * Reads the current collapse state without changing selection or mounting children.
   *
   * @returns Host collapse value, or undefined when absent or unavailable.
   * @throws Propagates host read failures.
   */
  get collapsed(): boolean | undefined {
    return this.getSnapshot()?.collapsed;
  }

  /**
   * Reads the immutable host snapshot for React external-store comparison.
   *
   * The stable node object is not itself a snapshot. No object is allocated here;
   * missing nodes can later reappear through synchronization or undo.
   * The host must reuse the snapshot reference until its state changes, then
   * replace it before notifying subscribers. React compares this reference with
   * Object.is; retaining the node object's identity does not suppress updates.
   *
   * @returns The host's cached snapshot, or undefined when missing/outside/destroyed.
   * @throws Propagates host read failures.
   */
  getSnapshot(): BlockEditorNodeSnapshot | undefined {
    return this.blocks?.getBlockNode(this.id);
  }

  /**
   * Observes this ID without creating a second store or one subscription per getter.
   *
   * The owner also releases retained subscriptions during destruction. A caller's
   * disposer remains safe after that cleanup and only removes its own subscription.
   *
   * @param listener - Callback that rereads the snapshot after a host notification.
   * @returns Idempotent disposer releasing this addressed host subscription.
   * @throws If destroyed during setup or delegated subscription setup fails;
   * an AggregateError reports a simultaneous cleanup failure.
   */
  subscribe(listener: () => void): () => void {
    if (!this.blocks || !this.subscribeToBlock) {
      throw new Error("BlockEditorNode is destroyed");
    }
    return this.subscribeToBlock(this.id, listener);
  }

  /**
   * Changes the list mode through the host without recomputing sibling numbers.
   *
   * Checkbox state and unrelated fields are preserved. Shortcuts and higher-level
   * behaviors own any combined changes, such as resetting checked on conversion.
   *
   * @param listType - Built-in list mode, or null to remove the list decoration.
   * @returns The host update has completed without storing an ordinal on this node.
   * @throws If destroyed/unavailable or the host rejects the list mode or update.
   */
  setListType(listType: BlockListType | null): void {
    this.update({ listType });
  }

  /**
   * Changes checkbox state using the host's current validation and undo policy.
   *
   * @param checked - New whole-block checkbox value.
   * @returns The host update has completed; no local optimistic snapshot is stored.
   * @throws If destroyed/unavailable or the host rejects the update.
   */
  setChecked(checked: boolean): void {
    this.update({ checked });
  }

  /**
   * Changes collapse state without owning a separate document or undo manager.
   *
   * @param collapsed - Whether the host should mark this block collapsed.
   * @returns The host update has completed; rendering policy remains with its consumer.
   * @throws If destroyed/unavailable or the host rejects the update.
   */
  setCollapsed(collapsed: boolean): void {
    this.update({ collapsed });
  }

  /**
   * Replaces this block's local appearance through the host.
   *
   * @param style - Complete style, or null to remove it.
   * @returns The host update has completed.
   * @throws If the node is unavailable or the host rejects the update.
   */
  setStyle(style: BlockStyle | null): void {
    this.update({ style });
  }

  /**
   * Copies the current block appearance without exposing the host snapshot.
   *
   * The host may contain malformed persisted fields; their values are preserved,
   * so consumers reading untrusted documents must check individual fields.
   *
   * @returns A detached style, or an empty object when absent.
   * @throws If the host read or cloning fails.
   */
  getStyle(): BlockStyle {
    return JSON.parse(JSON.stringify(this.getSnapshot()?.style ?? {}));
  }

  /**
   * Invalidates this borrowed node and releases its references to the host and subscription owner.
   *
   * Only the owning controller should call this method. Host references are dropped
   * before cleanup, so retained node references cannot read or mutate another lifetime.
   *
   * The controller independently releases all subscriptions it owns during destruction.
   *
   * @returns The node is inactive and its host references are released.
   */
  destroy(): void {
    this.blocks = undefined;
    // The callback captures the controller; a borrowed node must not retain it after teardown.
    this.subscribeToBlock = undefined;
  }

  /**
   * Delegates one presentation patch after checking this node's current availability.
   *
   * @param patch - Fields interpreted and validated by the host mutation boundary.
   * @returns The host has applied the patch according to its transaction policy.
   * @throws If destroyed/unavailable or delegated reads/writes fail.
   */
  private update(patch: BlockEditorNodePatch): void {
    if (!this.blocks) {
      throw new Error("BlockEditorNode is destroyed");
    }
    if (!this.getSnapshot()) {
      throw new Error(`Block ${this.id} is unavailable`);
    }
    this.blocks.updateBlockNode(this.id, patch);
  }
}
