import type { DocumentModel } from "@chulane/document-model";
import type { ReactEditorApi } from "@chulane/rivto-react";
import { readSidePage, SideNodeStore, type SideBlockPage } from "./side-node-store.ts";

/** Native container whose children are the authored page roots. */
export const SIDE_BLOCK_PAGE_TYPE = "rivto.side-block-page";
/** Native container whose children are document-owned side-note containers. */
export const SIDE_BLOCK_STORAGE_TYPE = "rivto.side-block-storage";

/** Block lookup and scoped metadata read needed for checking root identity. */
type PageRootReader = Parameters<typeof readSidePage>[0] & {
  readonly blocks: Pick<DocumentModel["blocks"], "getBlockNode" | "getParentId">;
};

/** Narrow editor operations used only by one-time page preparation. */
interface SideBlockPagePreparer {
  /** Root reads and atomic forest import used by schema initialization. */
  readonly blocks: Pick<ReactEditorApi["blocks"], "getRootIds" | "importForest">;
  /** Existing history used to group imported roots, hierarchy, and metadata outside local undo. */
  readonly history: Pick<ReactEditorApi["history"], "batchUpdatesWithoutHistory">;
  /**
   * Reads the fixed document model borrowed by this editor.
   *
   * @returns The document that owns both the block hierarchy and side metadata.
   */
  getDocument(): DocumentModel;
}

/**
 * Reads a valid extension-owned page and storage topology.
 *
 * Metadata is accepted only when both referenced blocks still exist with their
 * reserved types as distinct document roots. Malformed or stale metadata is left
 * untouched so callers can report it instead of silently adopting another tree.
 *
 * @param document - Document containing the topology metadata and blocks.
 * @returns Validated page and storage root IDs, or undefined when unavailable.
 */
export function getSideBlockPage(document: PageRootReader): SideBlockPage | undefined {
  const value = readSidePage(document);
  if (!value) {
    return undefined;
  }
  const page = document.blocks.getBlockNode(value.pageRootId);
  const storage = document.blocks.getBlockNode(value.storageRootId);
  if (
    value.pageRootId === value.storageRootId ||
    page?.type !== SIDE_BLOCK_PAGE_TYPE ||
    storage?.type !== SIDE_BLOCK_STORAGE_TYPE ||
    document.blocks.getParentId(page.id) !== null ||
    document.blocks.getParentId(storage.id) !== null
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
  const document = editor.getDocument();
  const existing = getSideBlockPage(document);
  if (existing) {
    return existing;
  }
  if (document.pluginData.getField("editor_sides", "page") !== undefined) {
    throw new Error("Side-block page metadata is invalid");
  }

  const authoredRootIds = editor.blocks.getRootIds();
  return editor.history.batchUpdatesWithoutHistory(() => {
    const store = new SideNodeStore(document);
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
      document.blocks.moveBlocks(
        authoredRootIds.map((id) => ({ id, targetId: page.id, position: "inside" })),
      );
      const pageChildIds = document.blocks.getChildIds(page.id);
      if (
        pageChildIds.length !== authoredRootIds.length ||
        pageChildIds.some((id, index) => id !== authoredRootIds[index])
      ) {
        throw new Error("Authored roots were not retained under the side-block page");
      }
    }
    const topology = { pageRootId: page.id, storageRootId: storage.id };
    store.setPage(topology);
    return topology;
  });
}

/**
 * Waits for the synchronized initializer to publish a valid side-block page.
 *
 * The follower never creates competing roots and removes both listeners when
 * the topology arrives or the owning sync demo is cancelled.
 *
 * @param document - Follower model receiving updates from the synchronized initializer.
 * @param signal - Host lifetime that cancels an incomplete synchronization.
 * @returns A promise resolving to the validated topology published by the initializer.
 * @throws If the host aborts before a valid topology arrives.
 */
export function waitForSideBlockPage(
  document: PageRootReader & {
    readonly pluginData: Pick<DocumentModel["pluginData"], "subscribe">;
  },
  signal: AbortSignal,
): Promise<SideBlockPage> {
  const existing = getSideBlockPage(document);
  if (existing) {
    return Promise.resolve(existing);
  }
  return new Promise((resolve, reject) => {
    let unsubscribe: () => void = () => undefined;
    const finish = () => {
      unsubscribe();
      signal.removeEventListener("abort", abort);
    };
    const refresh = () => {
      const page = getSideBlockPage(document);
      if (page) {
        finish();
        resolve(page);
      }
    };
    const abort = () => {
      finish();
      reject(signal.reason);
    };
    unsubscribe = document.pluginData.subscribe("editor_sides", refresh);
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) {
      abort();
    } else {
      refresh();
    }
  });
}
