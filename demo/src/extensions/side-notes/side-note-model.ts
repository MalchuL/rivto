/** Defines the document container, palette and creation rules for editable demo notes. */
import { z } from "zod";
import type { BlockNode } from "@chulane/document-model";
import type { NoteColumnId } from "../../editor-sides/column-options";
import {
  createEditableSideBlock,
  getStoredSideBlockContainer,
  type ReactEditorApi,
  DEFAULT_BLOCK_BACKGROUND_COLORS,
} from "@chulane/rivto-react";

/** Stable persisted block background tokens; the demo supplies its own default and transparent entries. */
const themeColors = DEFAULT_BLOCK_BACKGROUND_COLORS.filter(
  (color) => color !== "transparent" && color !== "",
);

/** Persisted block type for a note-owned document container. */
export const SIDE_NOTE_CONTAINER_TYPE = "demo.side-note-container";
/** Theme palette shared by the note's fill and border selectors. */
export const SIDE_NOTE_COLORS = ["default", "transparent", ...themeColors] as const;
/** Validates the editable container appearance and applies the demo defaults. */
export const sideNoteAppearanceSchema = z.object({
  fill: z.enum(SIDE_NOTE_COLORS).default("default"),
  borderColor: z.enum(SIDE_NOTE_COLORS).default("default"),
  borderStyle: z.enum(["solid", "dashed"]).default("solid"),
  animated: z.boolean().default(false),
  appearance: z.enum(["card", "editor"]).default("card"),
});

/** Validated properties of the document container displayed by a demo side note. */
export type SideNoteAppearance = z.infer<typeof sideNoteAppearanceSchema>;

/** Shared side-node type for note creation, presentation and storage cleanup. */
export const SIDE_NOTE_TYPE = "note";

/**
 * Resolves a renderer reference only while side storage still owns its note.
 *
 * @param document - Document containing topology and the referenced block.
 * @param rootBlockId - Candidate note-container identity from side-block data.
 * @returns The stable note node, or undefined outside the demo side storage.
 */
export function getStoredSideNoteContainer(
  document: Parameters<typeof getStoredSideBlockContainer>[0],
  rootBlockId: string,
): BlockNode | undefined {
  return getStoredSideBlockContainer(document, rootBlockId, SIDE_NOTE_CONTAINER_TYPE);
}

/** Extends general editable side-block creation with the host’s default writing block factory. */
type SideNoteEditor = Parameters<typeof createEditableSideBlock>[0] &
  Pick<ReactEditorApi, "defaultWritingBlockFactory">;

/** Optional initial text and the mounted Page accepting a new note. */
type CreateSideNoteOptions = {
  readonly content?: string;
  readonly layout?: Parameters<typeof createEditableSideBlock>[2];
};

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
  editor: SideNoteEditor,
  blockAnchorId: string,
  columnId: NoteColumnId,
  { content, layout }: CreateSideNoteOptions = {},
): void {
  const input = editor.defaultWritingBlockFactory.createEmptyBlock();
  createEditableSideBlock(
    editor,
    {
      blockAnchorId,
      type: SIDE_NOTE_TYPE,
      columnId,
      container: {
        type: SIDE_NOTE_CONTAINER_TYPE,
        children: [{ ...input, content: content ?? input.content }],
      },
    },
    layout,
  );
}
