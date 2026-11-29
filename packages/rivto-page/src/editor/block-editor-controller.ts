import { BlockPointerOwnership } from "./pointer/block-pointer-ownership";
import { BlockLayoutRegions } from "../presentation/components/block-layout/block-layout-regions";
import { BlockKeyboard } from "./keyboard/block-keyboard";
import { BlockWrapperRegistry } from "../presentation/components/block-wrapper/block-wrapper-registry";
import { BlockDropTargets } from "./drag-and-drop/block-drop-targets";
import type { BlockEditorApi } from "./block-editor-api";
import type { BlockRenderer } from "../presentation/renderers/types";
import { BlockEditorExtensions } from "./extensions/block-editor-extensions";
import { BlockEditorEvents } from "./events/block-editor-events";
import { BlockSlotRegistry } from "../presentation/slots/block-slot-registry";
import { BlockRendererRegistry } from "../presentation/renderers/block-renderer-registry";
import type { BlockEditorAdapter } from "../adapter/types";
import type { BlockEditorNodeApi } from "./blocks/block-editor-node-api";
import { BlockEditorNode } from "./blocks/block-editor-node";
import { ViewStateStore } from "@chulane/rivto-utils";

/** Identity token for one mounted root, independent of later attachments. */
interface BlockEditorAttachment {
  readonly root: HTMLElement;
  /** Releases native event listeners installed for this exact attachment. */
  readonly detachEvents: () => void;
}

/** Data source borrowed by one independently configurable block editor instance. */
export interface BlockEditorOptions {
  /** Stable data adapter; its lifetime and document resources remain with the host. */
  readonly adapter: BlockEditorAdapter;
  /** Content component for unregistered types; omission leaves their content area empty. */
  readonly fallbackRenderer?: BlockRenderer;
}

/** Owns block nodes, feature registrations, and one replaceable DOM attachment. */
export class BlockEditorController implements BlockEditorApi {
  /** Mounted layout ownership, released by refs and finally by this controller. */
  readonly regions = new BlockLayoutRegions();
  /** Borrowed data access and host selection; this editor never destroys the adapter. */
  readonly adapter: BlockEditorAdapter;
  /** Transient data retained for living blocks independently of DOM attachment. */
  readonly viewState: ViewStateStore;
  /** Feature setup and cleanup ownership, independent of view attachment. */
  readonly extensions: BlockEditorExtensions;
  /** Editor-owned presentation contributions with stable registration identities. */
  readonly slots: BlockSlotRegistry;
  /** Live host-supplied content components, separate from persisted block definitions. */
  readonly renderers: BlockRendererRegistry;
  /** Ordered host decorators retained independently of view attachment and DnD placement. */
  readonly wrappers: BlockWrapperRegistry;
  /** Typed native input registrations and observers of focus crossing the attached editor subtree. */
  readonly events: BlockEditorEvents;
  /** Semantic bindings and physical key state owned by this editor. */
  readonly keyboard: BlockKeyboard;
  /** Exclusive pointer reservation shared by selection and drag extensions. */
  readonly pointer = new BlockPointerOwnership();
  /** Explicit mounted regions and geometry-only destination lookup. */
  readonly dropTargets: BlockDropTargets;
  /** Current DOM root and its input/focus-listener cleanup; undefined while detached. Identity prevents stale disposers from detaching a newer root. */
  private attachment: BlockEditorAttachment | undefined;
  /** Permanent lifecycle flag set when destruction begins; rejects later attachment and node lookup, independently of view detachment. */
  private destroyed = false;
  /** Weakly cached nodes remain stable while a caller retains them. */
  private readonly nodes = new Map<string, WeakRef<BlockEditorNode>>();
  /** Active host subscriptions remain available for controller teardown. */
  private readonly subscriptions = new Set<() => void>();
  /** Removes cache keys after their unreferenced nodes are collected. */
  private readonly collectedNodes = new FinalizationRegistry<string>((id) => {
    // Finalization can arrive after a replacement node for the same ID was cached.
    if (!this.nodes.get(id)?.deref()) {
      this.nodes.delete(id);
    }
  });

  /**
   * Creates editor-owned managers without reading or subscribing to host data, or attaching DOM.
   *
   * The host creates this instance outside React rendering and destroys it when
   * its editing session ends. Views borrow it; unmounting a view only detaches DOM.
   *
   * @param options - Borrowed data adapter for this independently configured instance.
   * @param options.adapter - Live data source retained without taking ownership.
   * @param options.fallbackRenderer - Stable content component for unregistered types, if supplied.
   */
  constructor({ adapter, fallbackRenderer }: BlockEditorOptions) {
    this.adapter = adapter;
    const { blocks } = adapter;
    /**
     * Reads adapter membership without projecting a node when supported.
     *
     * @param id - Candidate block identity in the adapter's readable scope.
     * @returns Whether the block is available to this editor.
     * @throws Propagates host read failures.
     */
    const hasBlock = (id: string) => blocks.hasBlock?.(id) ?? blocks.getBlockNode(id) !== undefined;
    this.viewState = new ViewStateStore(hasBlock, (id, remove) => {
      if (blocks.subscribeBlockRemoval) {
        return blocks.subscribeBlockRemoval(id, remove);
      }
      return blocks.subscribeBlockNode(id, () => {
        if (!hasBlock(id)) {
          remove();
        }
      });
    });
    this.extensions = new BlockEditorExtensions(this);
    this.slots = new BlockSlotRegistry(this.extensions);
    this.renderers = new BlockRendererRegistry(this.extensions, fallbackRenderer);
    this.wrappers = new BlockWrapperRegistry(this.extensions);
    this.events = new BlockEditorEvents(this.extensions);
    this.keyboard = new BlockKeyboard(this.events, this.extensions);
    this.dropTargets = new BlockDropTargets(
      this.extensions,
      adapter.blocks,
      () => this.getRoot(),
      this.regions,
    );
  }

  /**
   * Reuses one live object per requested ID without reading or copying host snapshots.
   *
   * Missing IDs still receive objects so consumers can observe later restoration.
   * Updates, selection, display-list reordering, and detach/attach retain the same objects
   * while a caller still holds them. Unused objects may be collected.
   *
   * @param blockId - Stable identity inside this controller's adapter occurrence.
   * @returns Cached node owned by this controller and borrowed by the caller.
   * @throws If this controller has been destroyed.
   */
  getNode(blockId: string): BlockEditorNodeApi {
    if (this.destroyed) {
      throw new Error("BlockEditorController is destroyed");
    }
    // A weak reference does not keep the node alive; deref returns undefined after collection.
    let node = this.nodes.get(blockId)?.deref();
    if (!node) {
      node = new BlockEditorNode(blockId, this.adapter.blocks, (id, listener) =>
        this.subscribeNode(id, listener),
      );
      this.nodes.set(blockId, new WeakRef(node));
      this.collectedNodes.register(node, blockId);
    }
    return node;
  }

  /**
   * Connects one committed block editor root to this controller.
   *
   * Detach permits a later attachment; an old disposer cannot clear a newer one.
   * Input and focus listeners belong to this attachment. Registrations and nodes survive
   * detach/attach; input commands and host data are not created by attachment.
   * After publishing the root, attachment reports focus already inside it (such
   * as autoFocus during React commit). Observer failure rolls back the attachment.
   *
   * @param root - Mounted root owned by this block editor occurrence.
   * @returns Idempotent disposer detaching only this attachment.
   * @throws If destroyed, another root is still attached, or initial focus observers fail.
   */
  attach(root: HTMLElement): () => void {
    if (this.destroyed) {
      throw new Error("BlockEditorController is destroyed");
    }
    if (this.attachment) {
      throw new Error("BlockEditorController already has an attached root");
    }
    const attachment = { root, detachEvents: this.events.attach(root) };
    this.attachment = attachment;
    try {
      this.events.notifyInitialFocus(root);
    } catch (error) {
      this.attachment = undefined;
      try {
        attachment.detachEvents();
      } catch (cleanupError) {
        throw new AggregateError(
          [error, cleanupError],
          "Initial focus and attachment cleanup failed",
        );
      }
      throw error;
    }
    return () => {
      if (this.attachment === attachment) {
        this.attachment = undefined;
        attachment.detachEvents();
      }
    };
  }

  /**
   * Reads this occurrence's currently attached DOM root.
   *
   * @returns Mounted root, or null before attach, after detach, or after destruction.
   */
  getRoot(): HTMLElement | null {
    return this.attachment?.root ?? null;
  }

  /**
   * Permanently detaches this editor and releases extensions, registrations, nodes, and view state.
   *
   * @returns Attachment, node cache, and transient block values are cleared and
   * later attach/getNode calls are rejected; every cleanup is attempted and
   * repeated destruction is safe. The host adapter and document are not
   * destroyed. Unmount the view before ending the editing session; React owns
   * removal of rendered DOM.
   * @throws If called during extension setup, or AggregateError when cleanups fail.
   */
  destroy(): void {
    this.extensions.assertCanDestroy();
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    const errors: unknown[] = [];
    try {
      this.attachment?.detachEvents();
    } catch (error) {
      errors.push(error);
    }
    this.attachment = undefined;
    for (const resource of [this.keyboard, this.extensions, this.viewState]) {
      try {
        resource.destroy();
      } catch (error) {
        errors.push(error);
      }
    }
    for (const reference of this.nodes.values()) {
      try {
        reference.deref()?.destroy();
      } catch (error) {
        errors.push(error);
      }
    }
    this.nodes.clear();
    for (const dispose of this.subscriptions) {
      try {
        dispose();
      } catch (error) {
        errors.push(error);
      }
    }
    this.regions.destroy();
    if (errors.length) {
      throw new AggregateError(errors, "Failed to destroy block editor resources");
    }
  }

  /**
   * Subscribes to one block and retains its disposer until released or destroyed.
   *
   * Synchronous host notifications may destroy this controller during setup; in
   * that case the newly returned host disposer is released immediately.
   *
   * @param id - Stable ID to observe in the borrowed host adapter.
   * @param listener - Callback invoked for host notifications while active.
   * @returns Idempotent disposer for this individual subscription.
   * @throws If destroyed during setup or host subscription fails; an AggregateError
   * reports a simultaneous cleanup failure.
   */
  private subscribeNode(id: string, listener: () => void): () => void {
    let active = true;
    const release = this.adapter.blocks.subscribeBlockNode(id, () => {
      if (active) {
        listener();
      }
    });
    if (this.destroyed) {
      active = false;
      const error = new Error("BlockEditorNode is destroyed");
      try {
        release();
      } catch (cleanupError) {
        throw new AggregateError([error, cleanupError], "Block node subscription cleanup failed");
      }
      throw error;
    }
    const subscriptions = this.subscriptions;
    const dispose = () => {
      if (!active) {
        return;
      }
      active = false;
      subscriptions.delete(dispose);
      release();
    };
    subscriptions.add(dispose);
    return dispose;
  }
}
