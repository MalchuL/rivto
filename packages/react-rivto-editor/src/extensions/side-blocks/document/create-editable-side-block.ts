/** Creates document-owned editable containers from Page commands or headless initialization. */
import type { BlockInput } from "@chulane/document-model";
import type { DocumentEditorAPI } from "@chulane/rivto";
import { isDangerousKey } from "@chulane/rivto-utils";
import { SideLayoutController, type SideNode } from "@chulane/rivto-page";
import { DocumentSideNodeStore } from "./document-side-node-store";
import { getSideBlockPage, type SideBlockDocument } from "./side-block-page";

/** Narrow editor operations used only by editable side-block creation. */
interface EditableSideBlockEditor {
  /** Parent reads and ordinary insertion through the configured creation pipeline. */
  readonly blocks: Pick<DocumentEditorAPI["blocks"], "getParentId" | "insertBlock" | "removeBlock">;
  /** Existing document history used to group the container and side record. */
  readonly history: Pick<DocumentEditorAPI["history"], "batchUpdates">;
  /**
   * Reads the fixed document model borrowed by this editor.
   *
   * @returns The document that owns the prepared topology and new side block.
   */
  getDocument(): SideBlockDocument;
}

/** Input for a document-owned editable side block. */
export interface CreateEditableSideBlockInput {
  /** Existing authored block inside the prepared page. */
  readonly blockAnchorId: string;
  /** Extension-defined kind of editable content. */
  readonly type: string;
  /** Stable column ID chosen by the host, also required for headless creation. */
  readonly columnId: string;
  /** Ordinary block subtree inserted as one child of the storage root. */
  readonly container: BlockInput;
}

/** Side node whose data points to its document-owned container. */
type EditableSideBlock = SideNode<{ readonly rootBlockId: string }>;

/**
 * Creates an editable document subtree and its side-block record in one undo item.
 *
 * The prepared page and anchor are checked before block or plugin-data writes.
 * Ordinary insertion runs the container through the editor's complete creation
 * pipeline inside the history batch and retains supplied block IDs.
 *
 * @param editor - Borrowed editor for the prepared document.
 * @param input - Anchor, content kind, target column, and ordinary container subtree.
 * @param layout - Active Page columns for commands. A short-lived controller handles initial seeding.
 * @returns The new side-block record with its created container root ID.
 * @throws If the page is unprepared, the anchor is outside the authored page,
 * layout input is invalid, or delegated preparation or persistence fails.
 */
export function createEditableSideBlock(
  editor: EditableSideBlockEditor,
  input: CreateEditableSideBlockInput,
  layout?: Pick<SideLayoutController, "append">,
): EditableSideBlock {
  const model = editor.getDocument();
  const topology = getSideBlockPage(model);
  if (!topology) {
    throw new Error("Prepare the side-block page before creating editable side blocks");
  }
  if (!isAuthoredPageDescendant(editor.blocks, input.blockAnchorId, topology.pageRootId)) {
    throw new Error("Editable side blocks require an anchor inside the prepared page");
  }
  assertSideBlockTypeAndColumn(input);

  if (layout) {
    return insertEditableSideBlock(editor, input, topology.storageRootId, layout);
  }

  const temporaryLayout = new SideLayoutController({ store: new DocumentSideNodeStore(model) });
  try {
    temporaryLayout.addColumn({ id: input.columnId });
    return insertEditableSideBlock(editor, input, topology.storageRootId, temporaryLayout);
  } finally {
    temporaryLayout.destroy();
  }
}

/**
 * Inserts a container and records its identity through the selected column.
 *
 * History groups CRDT writes but does not roll them back when an insertion is rejected.
 * Remove the new subtree in the same batch if the layout refuses the side node.
 *
 * @param editor - Block insertion, removal and history of the prepared document.
 * @param input - Validated target and subtree to insert through ordinary block creation.
 * @param storageRootId - Hidden parent of all editable containers on this Page.
 * @param layout - Borrowed Page or temporary layout with the target column registered.
 * @returns The new node identity and the root ID of its editable subtree.
 * @throws If block creation, column insertion or cleanup fails.
 */
function insertEditableSideBlock(
  editor: Pick<EditableSideBlockEditor, "blocks" | "history">,
  input: CreateEditableSideBlockInput,
  storageRootId: string,
  layout: Pick<SideLayoutController, "append">,
): EditableSideBlock {
  return editor.history.batchUpdates(() => {
    const root = editor.blocks.insertBlock(input.container, { parentId: storageRootId });
    const data = { rootBlockId: root.id };
    try {
      const id = layout.append(input.columnId, input.blockAnchorId, { type: input.type, data });
      return { id, type: input.type, data };
    } catch (error) {
      editor.blocks.removeBlock(root.id);
      throw error;
    }
  });
}

/**
 * Checks whether a block is below the hidden authored-page root.
 *
 * @param blocks - Hierarchy reader for the current document.
 * @param blockAnchorId - Candidate visible page block.
 * @param pageRootId - Prepared page boundary that must contain the anchor.
 * @returns Whether walking current parents reaches the page root.
 */
function isAuthoredPageDescendant(
  blocks: Pick<EditableSideBlockEditor["blocks"], "getParentId">,
  blockAnchorId: string,
  pageRootId: string,
): boolean {
  const visited = new Set<string>();
  let current = blocks.getParentId(blockAnchorId);
  while (current !== undefined && current !== null && !visited.has(current)) {
    if (current === pageRootId) {
      return true;
    }
    visited.add(current);
    current = blocks.getParentId(current);
  }
  return false;
}

/**
 * Validates the host location and record fields before inserting the editable container.
 *
 * @param input - Candidate content kind and target column supplied by the host.
 * @returns Confirms the type and column are nonblank and the column is a safe storage key.
 * @throws If a runtime caller supplies an empty type or invalid location.
 */
function assertSideBlockTypeAndColumn(input: CreateEditableSideBlockInput): void {
  if (
    typeof input.type !== "string" ||
    !input.type.trim() ||
    typeof input.columnId !== "string" ||
    !input.columnId.trim() ||
    isDangerousKey(input.columnId)
  ) {
    throw new Error("Invalid editable side-block layout");
  }
}
