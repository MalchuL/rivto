/** Prepares and verifies the authored Page and its separate editable side storage. */
import { isPortableRecord } from "@chulane/rivto-utils";
import type { BlockNode, DocumentModel } from "@chulane/document-model";
import type { DocumentEditorAPI } from "@chulane/rivto";
import { SIDE_LAYOUT_PLUGIN_ID, SIDE_BLOCK_PAGE_TYPE, SIDE_BLOCK_STORAGE_TYPE } from "./constants";
import { DocumentSideNodeStore, type SideDocument } from "./document-side-node-store";

/** Root identities shared by every mounted occurrence of the prepared document. */
export interface SideBlockPage {
  /** Hidden root containing the visible page's blocks. */
  readonly pageRootId: string;
  /** Separate hidden root containing editable side subtrees. */
  readonly storageRootId: string;
}

/** Block lookup and scoped metadata read needed for checking root identity. */
type PageRootReader = {
  readonly pluginData: Pick<DocumentModel["pluginData"], "getField">;
  readonly blocks: Pick<DocumentModel["blocks"], "getBlockNode" | "getParentId">;
};

/** Shared document operations needed to validate the Page and persist editable side nodes. */
export type SideBlockDocument = SideDocument & PageRootReader;

/** Narrow editor operations used only by one-time page preparation. */
interface SideBlockPagePreparer {
  /** Root reads and atomic forest import used by schema initialization. */
  readonly blocks: Pick<DocumentEditorAPI["blocks"], "getRootIds" | "importForest">;
  /** Existing history used to group imported roots, hierarchy, and metadata outside local undo. */
  readonly history: Pick<DocumentEditorAPI["history"], "batchUpdatesWithoutHistory">;
  /**
   * Reads the fixed document model borrowed by this editor.
   *
   * @returns The document that owns both the block hierarchy and side metadata.
   */
  getDocument(): SideBlockDocument & {
    readonly blocks: Pick<DocumentModel["blocks"], "moveBlocks" | "getChildIds">;
  };
}

/**
 * Reads a valid extension-owned page and storage topology.
 *
 * Metadata is accepted only when both referenced blocks still exist with their
 * reserved types as distinct document roots. Malformed or stale metadata is left
 * untouched so callers can report it instead of silently adopting another tree.
 *
 * Missing or malformed metadata yields no root identities, even if a reserved
 * block happens to exist elsewhere in the document.
 *
 * @param model - Document exposing addressed plugin fields and the corresponding blocks.
 * @returns Validated page and storage root IDs, or undefined when unavailable.
 */
export function getSideBlockPage(model: PageRootReader): SideBlockPage | undefined {
  // Read only the optional Page topology, independently of column and node data.
  const value = model.pluginData.getField<SideBlockPage>(SIDE_LAYOUT_PLUGIN_ID, "page");
  if (typeof value?.pageRootId !== "string" || typeof value.storageRootId !== "string") {
    return undefined;
  }
  const page = model.blocks.getBlockNode(value.pageRootId);
  const storage = model.blocks.getBlockNode(value.storageRootId);
  if (
    value.pageRootId === value.storageRootId ||
    page?.type !== SIDE_BLOCK_PAGE_TYPE ||
    storage?.type !== SIDE_BLOCK_STORAGE_TYPE ||
    model.blocks.getParentId(page.id) !== null ||
    model.blocks.getParentId(storage.id) !== null
  ) {
    return undefined;
  }
  return value;
}

/**
 * Creates the extension-owned page and storage roots around current authored roots.
 *
 * Repeated calls on the same synchronized document return the stored topology.
 * The host must perform the first call once before starting replication; concurrent
 * first calls on disconnected peers cannot elect one topology from CRDT metadata.
 * Existing authored root identities and order are retained under the page root.
 * The initialization transaction is excluded from user undo history.
 *
 * @param editor - Editor whose current document roots become page children.
 * @returns Stable page and storage root identities.
 * @throws If existing metadata is malformed, reserved types are unavailable, or a
 * delegated block operation rejects the topology.
 */
export function prepareSideBlockPage(editor: SideBlockPagePreparer): SideBlockPage {
  const model = editor.getDocument();
  const existing = getSideBlockPage(model);
  if (existing) {
    return existing;
  }
  if (model.pluginData.getField(SIDE_LAYOUT_PLUGIN_ID, "page") !== undefined) {
    throw new Error("Side-block page metadata is invalid");
  }

  const authoredRootIds = editor.blocks.getRootIds();
  return editor.history.batchUpdatesWithoutHistory(() => {
    const store = new DocumentSideNodeStore(model);
    store.prepare();
    const { roots } = editor.blocks.importForest([
      { type: SIDE_BLOCK_PAGE_TYPE },
      { type: SIDE_BLOCK_STORAGE_TYPE },
    ]);
    const [page, storage] = roots;
    if (!page || !storage) {
      throw new Error("Side-block topology roots were not created");
    }
    if (authoredRootIds.length) {
      model.blocks.moveBlocks(
        authoredRootIds.map((id) => ({ id, targetId: page.id, position: "inside" })),
      );
      const pageChildIds = model.blocks.getChildIds(page.id);
      if (
        pageChildIds.length !== authoredRootIds.length ||
        pageChildIds.some((id, index) => id !== authoredRootIds[index])
      ) {
        throw new Error("Authored roots were not retained under the side-block page");
      }
    }
    const topology = { pageRootId: page.id, storageRootId: storage.id };
    // Associate the authored page and its storage root with the initial shared
    // collections in the same history-excluded initialization transaction.
    model.pluginData.setField(SIDE_LAYOUT_PLUGIN_ID, "page", topology);
    return topology;
  });
}

/** Follower reading both roots while subscribed to the initializer's metadata. */
type SideBlockPageFollower = PageRootReader & {
  readonly pluginData: Pick<DocumentModel["pluginData"], "subscribe">;
};

/**
 * Waits for the synchronized initializer to publish a valid side-block page.
 *
 * The follower never creates competing roots and removes both listeners when
 * the topology arrives or the owning synchronization session is cancelled.
 *
 * @param model - Follower model receiving updates from the synchronized initializer.
 * @param signal - Host lifetime that cancels an incomplete synchronization.
 * @returns A promise resolving to the validated topology published by the initializer.
 * @throws Rejects with the signal reason if cancelled before a valid topology arrives.
 * An already prepared page resolves immediately even if the signal was aborted.
 */
export function waitForSideBlockPage(
  model: SideBlockPageFollower,
  signal: AbortSignal,
): Promise<SideBlockPage> {
  const existing = getSideBlockPage(model);
  if (existing) {
    return Promise.resolve(existing);
  }
  return new Promise((resolve, reject) => {
    let unsubscribe: () => void = () => undefined;
    /**
     * Stops observing both possible outcomes of this wait.
     *
     * @returns Releases the plugin subscription and the host abort listener.
     */
    const finish = () => {
      unsubscribe();
      signal.removeEventListener("abort", abort);
    };
    /**
     * Rechecks both document roots after a side namespace change.
     *
     * @returns Resolves the wait only once both roots match the published identities.
     */
    const refresh = () => {
      const page = getSideBlockPage(model);
      if (page) {
        finish();
        resolve(page);
      }
    };
    /**
     * Cancels this follower without writing any local topology.
     *
     * @returns Rejects the pending wait with the host's abort reason after cleanup.
     */
    const abort = () => {
      finish();
      reject(signal.reason);
    };
    unsubscribe = model.pluginData.subscribe(SIDE_LAYOUT_PLUGIN_ID, refresh);
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) {
      abort();
    } else {
      refresh();
    }
  });
}

/**
 * Resolves a renderer reference only while side storage still owns its container.
 *
 * @param model - Document containing topology and the referenced block.
 * @param rootBlockId - Candidate container identity from side-block data.
 * @param containerType - Block type owned by the extension.
 * @returns The stable block node, or undefined outside storage or for a different type.
 */
export function getStoredSideBlockContainer(
  model: PageRootReader,
  rootBlockId: string,
  containerType: string,
): BlockNode | undefined {
  const topology = getSideBlockPage(model);
  const block = model.blocks.getBlockNode(rootBlockId);
  return topology &&
    model.blocks.getParentId(rootBlockId) === topology.storageRootId &&
    block?.type === containerType
    ? block
    : undefined;
}

/** Document and block deletion borrowed for the store's lifetime. */
interface SideBlockStoreEditor {
  /**
   * Binds storage and removal checks to one document for the adapter's lifetime.
   *
   * @returns The model shared by the store and the editor's block commands.
   */
  getDocument(): SideBlockDocument;
  readonly blocks: Pick<DocumentEditorAPI["blocks"], "removeBlock">;
}

/**
 * Creates a document store that removes owned editable subtrees with their side nodes.
 *
 * Explicit removal and clear run the cleanup inside the adapter's history batch.
 * A stale reference must never delete a block moved outside side storage.
 * Column subscriptions end on unmount. The adapter shares the document’s node cache.
 *
 * @param editor - Fixed document editor shared by this view and other occurrences.
 * @param containers - Mapping from editable side node types to their exclusive container block types.
 * Other node types, including comments without subtrees, only lose their side data.
 * @returns A store to share between Page layouts borrowing the same editor.
 */
export function createSideBlockStore(
  editor: SideBlockStoreEditor,
  containers: Readonly<Record<string, string>>,
): DocumentSideNodeStore {
  const model = editor.getDocument();
  return new DocumentSideNodeStore(model, ({ type, data }) => {
    if (
      !Object.hasOwn(containers, type) ||
      !isPortableRecord(data) ||
      typeof data.rootBlockId !== "string"
    ) {
      return;
    }
    const { rootBlockId } = data;
    if (getStoredSideBlockContainer(model, rootBlockId, containers[type]!)) {
      editor.blocks.removeBlock(rootBlockId);
    }
  });
}
