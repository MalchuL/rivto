import type { BlockInput, DocumentModel } from "@chulane/document-model";
import type { ReactEditorApi } from "../../editor/types";
import {
  createSideBlock,
  type SideBlock,
  type SideBlockPlacement,
  type SideBlockSpacing,
} from "./side-blocks-store";
import { isSideBlockWidth } from "./side-block-width-value";

/** Native container whose children are the authored page roots. */
export const SIDE_BLOCK_PAGE_TYPE = "rivto.side-block-page";
/** Native container whose children are document-owned side-note containers. */
export const SIDE_BLOCK_STORAGE_TYPE = "rivto.side-block-storage";

/** Namespaced document pointer to the extension-owned root topology. */
const SIDE_BLOCK_PAGE_PLUGIN_ID = "rivto.side-block-page";

/** Stable identities of the authored page and its side-note storage sibling. */
export interface SideBlockPage {
  /** Root whose children are displayed by the main Page panel. */
  readonly pageRootId: string;
  /** Sibling root whose children own editable side-note subtrees. */
  readonly storageRootId: string;
}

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
  getDocument(): SideBlockPagePreparationDocument;
}

/** Narrow editor operations used only by editable side-block creation. */
interface EditableSideBlockEditor {
  /** Parent reads and ordinary insertion through the configured creation pipeline. */
  readonly blocks: Pick<ReactEditorApi["blocks"], "getParentId" | "insertBlock">;
  /** Existing document history used to group the container and side record. */
  readonly history: Pick<ReactEditorApi["history"], "batchUpdates">;
  /**
   * Reads the fixed document model borrowed by this editor.
   *
   * @returns The document that owns the prepared topology and new side block.
   */
  getDocument(): EditableSideBlockDocument;
}

/** Input for a document-owned editable side block. */
export interface CreateEditableSideBlockInput {
  /** Existing authored block inside the prepared page. */
  readonly anchorId: string;
  /** Registered side-block renderer type. */
  readonly type: string;
  /** Vertical spacing policy; defaults to reserve. */
  readonly spacing?: SideBlockSpacing;
  /** Layout placement; defaults to right. */
  readonly placement?: SideBlockPlacement;
  /** Preferred side-column width in CSS pixels. */
  readonly width?: number;
  /** Ordinary block subtree inserted as one child of the storage root. */
  readonly container: BlockInput;
}

/** Side-block record whose data points to its document-owned container. */
export interface EditableSideBlock extends SideBlock {
  /** Stable document container rendered by the side panel. */
  readonly data: { readonly rootBlockId: string };
}

/** Document reads required to validate the persisted topology pointer. */
interface SideBlockPageDocument {
  /** Reads referenced topology blocks and their current parents. */
  readonly blocks: Pick<DocumentModel["blocks"], "getBlockNode" | "getParentId">;
  /** Reads the extension-owned topology namespace. */
  readonly pluginData: Pick<DocumentModel["pluginData"], "get">;
}

/** Additional writes used only while initializing the topology. */
interface SideBlockPagePreparationDocument extends SideBlockPageDocument {
  /** Moves authored roots and verifies their resulting page order. */
  readonly blocks: SideBlockPageDocument["blocks"] &
    Pick<DocumentModel["blocks"], "moveBlocks" | "getChildIds">;
  /** Reads and publishes the topology namespace after hierarchy initialization. */
  readonly pluginData: Pick<DocumentModel["pluginData"], "get" | "set">;
}

/** Topology reads combined with the exact capabilities delegated to side-block creation. */
type EditableSideBlockDocument = SideBlockPageDocument & Parameters<typeof createSideBlock>[0];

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
export function getSideBlockPage(document: SideBlockPageDocument): SideBlockPage | undefined {
  const value = document.pluginData.get<unknown>(SIDE_BLOCK_PAGE_PLUGIN_ID);
  if (!isSideBlockPage(value)) {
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
  if (document.pluginData.get(SIDE_BLOCK_PAGE_PLUGIN_ID) !== undefined) {
    throw new Error("Side-block page metadata is invalid");
  }

  const authoredRootIds = editor.blocks.getRootIds();
  return editor.history.batchUpdatesWithoutHistory(() => {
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
    document.pluginData.set(SIDE_BLOCK_PAGE_PLUGIN_ID, topology);
    return topology;
  });
}

/**
 * Creates an editable document subtree and its side-block record in one undo item.
 *
 * The prepared page and anchor are checked before block or plugin-data writes.
 * Ordinary insertion runs the container through the editor's complete creation
 * pipeline inside the history batch and retains supplied block IDs.
 *
 * @param editor - Borrowed editor for the prepared document.
 * @param input - Anchor, renderer, layout, and ordinary container subtree.
 * @returns The new side-block record with its created container root ID.
 * @throws If the page is unprepared, the anchor is outside the authored page,
 * layout input is invalid, or delegated preparation or persistence fails.
 */
export function createEditableSideBlock(
  editor: EditableSideBlockEditor,
  input: CreateEditableSideBlockInput,
): EditableSideBlock {
  const document = editor.getDocument();
  const topology = getSideBlockPage(document);
  if (!topology) {
    throw new Error("Prepare the side-block page before creating editable side blocks");
  }
  if (!isAuthoredPageDescendant(editor, input.anchorId, topology.pageRootId)) {
    throw new Error("Editable side blocks require an anchor inside the prepared page");
  }
  assertSideBlockLayout(input);

  return editor.history.batchUpdates(() => {
    const root = editor.blocks.insertBlock(input.container, { parentId: topology.storageRootId });
    const sideBlock = createSideBlock(document, {
      anchorId: input.anchorId,
      type: input.type,
      spacing: input.spacing,
      placement: input.placement,
      width: input.width,
      data: { rootBlockId: root.id },
    });
    return { ...sideBlock, data: { rootBlockId: root.id } };
  });
}

/**
 * Checks whether a block is below the hidden authored-page root.
 *
 * @param editor - Hierarchy reader for the current document.
 * @param anchorId - Candidate visible page block.
 * @param pageRootId - Prepared page boundary that must contain the anchor.
 * @returns Whether walking current parents reaches the page root.
 */
function isAuthoredPageDescendant(
  editor: Pick<EditableSideBlockEditor, "blocks">,
  anchorId: string,
  pageRootId: string,
): boolean {
  const visited = new Set<string>();
  let current = editor.blocks.getParentId(anchorId);
  while (current !== undefined && current !== null && !visited.has(current)) {
    if (current === pageRootId) {
      return true;
    }
    visited.add(current);
    current = editor.blocks.getParentId(current);
  }
  return false;
}

/**
 * Validates layout fields that createSideBlock would otherwise reject after insertion.
 *
 * @param input - Candidate renderer and optional layout fields.
 * @returns The input is safe to combine with a newly inserted container.
 * @throws If a runtime caller supplies an empty type or unsupported layout value.
 */
function assertSideBlockLayout(input: CreateEditableSideBlockInput): void {
  if (
    !input.type.trim() ||
    (input.spacing !== undefined && input.spacing !== "reserve" && input.spacing !== "flow") ||
    (input.placement !== undefined &&
      input.placement !== "left" &&
      input.placement !== "right" &&
      input.placement !== "full") ||
    (input.width !== undefined && !isSideBlockWidth(input.width))
  ) {
    throw new Error("Invalid editable side-block layout");
  }
}

/**
 * Checks the opaque plugin value before dereferencing topology identities.
 *
 * @param value - Detached plugin-data value.
 * @returns Whether both required root identities are nonempty strings.
 */
function isSideBlockPage(value: unknown): value is SideBlockPage {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const pageRootId = Reflect.get(value, "pageRootId");
  const storageRootId = Reflect.get(value, "storageRootId");
  return (
    typeof pageRootId === "string" &&
    !!pageRootId &&
    typeof storageRootId === "string" &&
    !!storageRootId
  );
}
