import type { BlockInput } from "@chulane/document-model";
import type { ReactEditorApi } from "@chulane/rivto-react";
import { isEditorSideWidth, SideLayoutController, type SideNode } from "@chulane/rivto-page";
import { getDemoColumn, demoColumnOptions, type NoteColumnId } from "./column-options.ts";
import { SideNodeStore } from "./side-node-store.ts";
import { getSideBlockPage } from "./side-block-page.ts";

/** Narrow editor operations used only by editable side-block creation. */
interface EditableSideBlockEditor {
  /** Parent reads and ordinary insertion through the configured creation pipeline. */
  readonly blocks: Pick<ReactEditorApi["blocks"], "getParentId" | "insertBlock" | "removeBlock">;
  /** Existing document history used to group the container and side record. */
  readonly history: Pick<ReactEditorApi["history"], "batchUpdates">;
  /**
   * Reads the fixed document model borrowed by this editor.
   *
   * @returns The document that owns the prepared topology and new side block.
   */
  getDocument(): ReturnType<ReactEditorApi["getDocument"]>;
}

/** Input for a document-owned editable side block. */
export interface CreateEditableSideBlockInput {
  /** Existing authored block inside the prepared page. */
  readonly blockAnchorId: string;
  /** Extension-defined kind of editable content. */
  readonly type: string;
  /** Host column for the new note. Defaults to the right reservation column. */
  readonly columnId?: NoteColumnId;
  /** Preferred individual card width in CSS pixels. */
  readonly width?: number;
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
 * @param input - Anchor, content kind, optional location and width, and ordinary container subtree.
 * @param layout - Active Page columns for commands. A short-lived controller handles initial seeding.
 * @returns The new side-block record with its created container root ID.
 * @throws If the page is unprepared, the anchor is outside the authored page,
 * layout input is invalid, or delegated preparation or persistence fails.
 */
export function createEditableSideBlock(
  editor: EditableSideBlockEditor,
  input: CreateEditableSideBlockInput,
  layout?: Parameters<typeof getDemoColumn>[0],
): EditableSideBlock {
  const document = editor.getDocument();
  const topology = getSideBlockPage(document);
  if (!topology) {
    throw new Error("Prepare the side-block page before creating editable side blocks");
  }
  if (!isAuthoredPageDescendant(editor.blocks, input.blockAnchorId, topology.pageRootId)) {
    throw new Error("Editable side blocks require an anchor inside the prepared page");
  }
  assertSideBlockLayout(input);

  const store = new SideNodeStore(document);
  const seed = layout ? undefined : new SideLayoutController({ store });
  try {
    const column = getDemoColumn(layout ?? seed!, input.columnId ?? "right");
    return editor.history.batchUpdates(() => {
      const root = editor.blocks.insertBlock(input.container, { parentId: topology.storageRootId });
      const data = { rootBlockId: root.id };
      let id: string;
      try {
        id = column.append(input.blockAnchorId, { type: input.type, data });
      } catch (error) {
        // History groups CRDT writes but does not roll them back when an insertion is rejected.
        editor.blocks.removeBlock(root.id);
        throw error;
      }
      if (input.width !== undefined) {
        store.setNodeWidth(id, input.width);
        return { id, type: input.type, data, width: input.width };
      }
      return { id, type: input.type, data };
    });
  } finally {
    seed?.destroy();
  }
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
 * @param input - Candidate content kind, optional location and initial width.
 * @returns The input is safe to combine with a newly inserted container.
 * @throws If a runtime caller supplies an empty type or invalid location or width.
 */
function assertSideBlockLayout(input: CreateEditableSideBlockInput): void {
  if (
    !input.type.trim() ||
    (input.columnId !== undefined &&
      (typeof input.columnId !== "string" || !Object.hasOwn(demoColumnOptions, input.columnId))) ||
    (input.width !== undefined && !isEditorSideWidth(input.width))
  ) {
    throw new Error("Invalid editable side-block layout");
  }
}
