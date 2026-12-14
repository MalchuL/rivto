/** Defines the document container, palette and creation rules for editable demo notes. */
import { z } from "zod";
import type { BlockNode } from "@chulane/document-model";
import type { NoteColumnId } from "../../editor-sides/column-options";
import { createEditableSideBlock } from "../../editor-sides/create-editable-side-block";
import { getSideBlockPage } from "../../editor-sides/side-block-page";
import type { ReactEditorApi } from "@chulane/rivto-react";
import { DEFAULT_BLOCK_BACKGROUND_COLORS } from "../../../../packages/react-rivto-editor/src/blocks/style/background-color-constants";

/** Stable persisted block background tokens; empty means the theme default. */
export const BLOCK_BACKGROUND_COLORS = DEFAULT_BLOCK_BACKGROUND_COLORS.filter(
  (color) => color !== "transparent",
);

/** Persisted block type for a note-owned document container. */
export const SIDE_NOTE_CONTAINER_TYPE = "demo.side-note-container";
/** Theme palette shared by the note's fill and border selectors. */
const COLORS = ["default", "transparent", ...BLOCK_BACKGROUND_COLORS.slice(1)] as const;
/** Validates the editable container appearance and applies the demo defaults. */
export const appearanceSchema = z.object({
  fill: z.enum(COLORS).default("default"),
  borderColor: z.enum(COLORS).default("default"),
  borderStyle: z.enum(["solid", "dashed"]).default("solid"),
  animated: z.boolean().default(false),
  appearance: z.enum(["card", "editor"]).default("card"),
});

/**
 * Resolves a renderer reference only while side storage still owns its note.
 *
 * @param document - Document containing topology and the referenced block.
 * @param rootBlockId - Candidate note-container identity from side-block data.
 * @returns The stable note node, or undefined outside the demo side storage.
 */
export function getStoredSideNoteContainer(
  document: Parameters<typeof getSideBlockPage>[0],
  rootBlockId: string,
): BlockNode | undefined {
  const topology = getSideBlockPage(document);
  const block = document.blocks.getBlockNode(rootBlockId);
  return topology &&
    document.blocks.getParentId(rootBlockId) === topology.storageRootId &&
    block?.type === SIDE_NOTE_CONTAINER_TYPE
    ? block
    : undefined;
}

/** Editor contract already required by general editable side-block creation. */
type EditableSideBlockEditor = Parameters<typeof createEditableSideBlock>[0];

/**
 * Creates a note association and its independent document subtree together.
 *
 * @param editor - Editor owning the document and block creation policy.
 * @param blockAnchorId - Document block that anchors the note.
 * @param columnId - User-selected column, shared across views of this document.
 * The host determines whether it reserves space in the Page layout.
 * @param options - Content and presentation available at creation.
 * @param options.content - Optional initial text for its first block.
 * @param options.layout - Active Page layout for commands. Omit for initial document seeding.
 * @returns Creates the note and its subtree in one history batch.
 * @throws If the page is unprepared, the anchor is outside the authored page, or persistence fails.
 */
export function createSideNote(
  editor: EditableSideBlockEditor & Pick<ReactEditorApi, "defaultWritingBlockFactory">,
  blockAnchorId: string,
  columnId: NoteColumnId,
  {
    content,
    layout,
  }: {
    readonly content?: string;
    readonly layout?: Parameters<typeof createEditableSideBlock>[2];
  } = {},
): void {
  const input = editor.defaultWritingBlockFactory.createEmptyBlock();
  createEditableSideBlock(
    editor,
    {
      blockAnchorId,
      type: "note",
      columnId,
      container: {
        type: SIDE_NOTE_CONTAINER_TYPE,
        children: [{ ...input, content: content ?? input.content }],
      },
    },
    layout,
  );
}
