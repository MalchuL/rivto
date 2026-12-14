import type { BlockInput } from "@chulane/document-model";
import type { ReactEditorApi } from "../../editor/types";
import {
  isEditorSideWidth,
  type EditorSide,
  type EditorSidePlacement,
  type EditorSideSpacing,
} from "@chulane/rivto-page";
import { createEditorSide } from "../editor-sides/editor-sides-store";
import type { PageRootReader, EditorSideDocument } from "../editor-sides/types";
import { getSideBlockPage } from "./side-block-page";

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
  readonly blockAnchorId: string;
  /** Registered side-block renderer type. */
  readonly type: string;
  /** Vertical spacing policy; defaults to reserve. */
  readonly spacing?: EditorSideSpacing;
  /** Layout placement; defaults to right. */
  readonly placement?: EditorSidePlacement;
  /** Preferred side-column width in CSS pixels. */
  readonly width?: number;
  /** Ordinary block subtree inserted as one child of the storage root. */
  readonly container: BlockInput;
}

/** Side-block record whose data points to its document-owned container. */
export interface EditableSideBlock extends EditorSide {
  /** Stable document container rendered by the side panel. */
  readonly data: { readonly rootBlockId: string };
}

/** Topology reads combined with the exact capabilities delegated to side-block creation. */
type EditableSideBlockDocument = PageRootReader & EditorSideDocument;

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
  if (!isAuthoredPageDescendant(editor.blocks, input.blockAnchorId, topology.pageRootId)) {
    throw new Error("Editable side blocks require an anchor inside the prepared page");
  }
  assertSideBlockLayout(input);

  return editor.history.batchUpdates(() => {
    const root = editor.blocks.insertBlock(input.container, { parentId: topology.storageRootId });
    const sideBlock = createEditorSide(document, {
      blockAnchorId: input.blockAnchorId,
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
 * Validates layout fields that createEditorSide would otherwise reject after insertion.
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
    (input.width !== undefined && !isEditorSideWidth(input.width))
  ) {
    throw new Error("Invalid editable side-block layout");
  }
}
