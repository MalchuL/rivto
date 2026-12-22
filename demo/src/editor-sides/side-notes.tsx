/** Editable side notes live in the journal document, outside the visible Page tree. */
import { useContext } from "react";
import { z } from "zod";
import { ChildrenPanel, type DocumentEditorAPI, type EditorBlock } from "@chulane/rivto";
import type { SideColumn } from "@chulane/rivto-page";
import {
  BlockHandleContext,
  EditorPanel,
  PageSurface,
  type ReactEditorApi,
  useReactPanel,
} from "@chulane/rivto-react";
import { PanelsTopLeft, X } from "lucide-react";

/** The demo reserves one document-local ID and type for each of its two hidden roots. */
export const JOURNAL_PAGE = "demo.side-page";
const SIDE_STORAGE = "demo.side-storage";
const SIDE_NOTE = "demo.side-note";

/**
 * Leaves structural blocks without visible content. Each panel starts at their children.
 *
 * @returns No row content for a hidden root.
 */
function HiddenRoot() {
  return null;
}

/**
 * Registers the two document roots and the container for each independent note.
 *
 * Document-wide canvas projection must skip both roots. The journal panel
 * projects only its authored children, and the note panels have no canvas.
 *
 * @param blockTypes - Extension-scoped registry that releases these definitions on teardown.
 * @returns Installs the hidden roots and validates the anchor on each note.
 * @throws If any type is already registered.
 */
export function registerSideNoteTypes(blockTypes: Pick<ReactEditorApi["blockTypes"], "register">) {
  for (const type of [JOURNAL_PAGE, SIDE_STORAGE]) {
    blockTypes.register({
      definition: { type, title: type },
      render: HiddenRoot,
      separatesBlockElements: true,
    });
  }
  blockTypes.register({
    definition: {
      type: SIDE_NOTE,
      title: "Side note",
      propSchema: z.object({ blockAnchorId: z.string().min(1) }).strict(),
    },
    render: HiddenRoot,
  });
}

/**
 * Places authored blocks under the Page root and starts a separate note collection.
 *
 * Review reports capture visible rows only. A complete journal snapshot already
 * includes its storage root and must keep the original note IDs and children.
 *
 * @param blocks - Detached report rows, a complete journal forest, or an empty initial Page.
 * @returns The document roots to seed or load into the journal.
 * @throws If a report contains only one reserved root or misuses a reserved ID.
 */
export function journalRoots(blocks: EditorBlock[]): EditorBlock[] {
  const page = blocks.find((block) => block.id === JOURNAL_PAGE);
  const storage = blocks.find((block) => block.id === SIDE_STORAGE);
  if (page || storage) {
    if (page?.type !== JOURNAL_PAGE || storage?.type !== SIDE_STORAGE) {
      throw new Error("Invalid journal or side storage root");
    }
    return blocks;
  }
  return [JOURNAL_PAGE, SIDE_STORAGE].map((type) => ({
    id: type,
    type,
    content: "",
    props: {},
    pluginData: {},
    listProps: {},
    children: type === JOURNAL_PAGE ? blocks : [],
  }));
}

/**
 * Prepares a fresh demo document before seeding its visible blocks.
 *
 * The host keeps this children panel for journal commands and browser inspection.
 * Snapshot and history operations still address the entire shared document.
 *
 * @param editor - Empty document editor with the side-note types installed.
 * @returns A journal-scoped panel owned by the demo until the editor cache closes.
 * @throws If a reserved root already exists or insertion fails.
 */
export function createJournalPage(editor: DocumentEditorAPI) {
  editor.history.batchUpdatesWithoutHistory(() => {
    for (const root of journalRoots([])) {
      editor.blocks.insertBlock(root);
    }
  });
  return new ChildrenPanel(editor, { rootBlockId: JOURNAL_PAGE });
}

type NoteEditor = Pick<ReactEditorApi, "defaultWritingBlockFactory"> & {
  readonly blocks: Pick<DocumentEditorAPI["blocks"], "insertBlock">;
};

/**
 * Inserts a note and its initial writing blocks in one document operation.
 *
 * Storage child order determines the order of notes sharing an anchor. The
 * anchor ID belongs to the container so copying a paragraph never copies its note.
 *
 * @param editor - Document editor with access to the separate storage root.
 * @param blockAnchorId - Journal block checked by the invoking panel.
 * @param lines - Sample paragraphs. A menu action starts with one empty writing block.
 * @returns Adds the complete subtree to shared history and notifies mounted columns.
 * @throws If the writing factory or block insertion rejects the note.
 */
export function addSideNote(editor: NoteEditor, blockAnchorId: string, lines = [""]) {
  editor.blocks.insertBlock(
    {
      type: SIDE_NOTE,
      props: { blockAnchorId },
      children: lines.map((content) => ({
        ...editor.defaultWritingBlockFactory.createEmptyBlock(),
        content,
      })),
    },
    { parentId: SIDE_STORAGE },
  );
}

/**
 * Displays the editable children of an independent note in the left margin.
 *
 * The panel borrows the document editor. Its own commands and selection are
 * bounded to the note subtree. Empty element IDs are invalid, so the absent
 * element root prevents this Page-only panel from creating Edgeless cards.
 * Clicking its handles must never navigate the journal into private storage.
 *
 * @param props - Card identity and cleanup.
 * @param props.noteId - Container ID distinct from the visible journal anchor.
 * @returns A compact Page without side columns or trailing controls. When
 * empty, the note still accepts a drop or a click to create its first block.
 * @throws Outside the host panel.
 */
function SideNote({ noteId }: { noteId: string }) {
  const { editor } = useReactPanel();
  const handles = useContext(BlockHandleContext);
  /**
   * Deletes only the owned subtree, even if a stale button survives a remote move.
   *
   * @returns Removes this note and its children without changing the anchored block.
   * @throws If removal of the stored subtree fails.
   */
  function remove() {
    if (
      editor.blocks.getParentId(noteId) === SIDE_STORAGE &&
      editor.blocks.getBlockNode(noteId)?.type === SIDE_NOTE
    ) {
      editor.blocks.removeBlock(noteId);
    }
  }
  return (
    <section className="demo-pin" aria-label="Side note">
      <header>
        <PanelsTopLeft size={16} /> Side note
        <button
          type="button"
          aria-label="Delete side note"
          title="Delete side note"
          onClick={remove}
        >
          <X size={15} />
        </button>
      </header>
      <BlockHandleContext.Provider value={{ ...handles, onOpen: undefined }}>
        <EditorPanel editor={editor} rootBlockId={noteId} rootElementId="">
          <PageSurface />
        </EditorPanel>
      </BlockHandleContext.Provider>
    </section>
  );
}

/**
 * Projects the stored notes into temporary side items while the journal is mounted.
 *
 * Keep existing panels when a sibling is inserted or removed. An absent anchor
 * hides its notes without destroying data that undo or a peer can make visible again.
 * Edits inside a note are handled by its own panel, independently of placement.
 *
 * @param blocks - Document reads for storage and structural changes, including undo.
 * @param page - Membership check scoped to the authored journal.
 * @param column - Left margin owned and detached by the calling Page.
 * @returns Stops observing the document before the host removes the column.
 * @throws If the column rejects a placement.
 */
export function watchSideNotes(
  blocks: Pick<DocumentEditorAPI["blocks"], "getChildIds" | "getBlockNode" | "subscribeStructure">,
  page: Pick<DocumentEditorAPI["blocks"], "hasBlock">,
  column: Pick<SideColumn, "insert" | "remove">,
) {
  const mounted = new Map<string, { anchor: string; itemId: string }>();
  /**
   * Restores missing cards in storage order and removes stale occurrences.
   *
   * @returns Updates placement without writing to document history.
   * @throws If a live column rejects a note.
   */
  function refresh() {
    const notes = new Map<string, string>();
    for (const id of blocks.getChildIds(SIDE_STORAGE)) {
      const note = blocks.getBlockNode(id);
      const anchor = note?.props.blockAnchorId;
      if (note?.type === SIDE_NOTE && typeof anchor === "string" && page.hasBlock(anchor)) {
        notes.set(id, anchor);
      }
    }
    for (const [id, entry] of mounted) {
      if (notes.get(id) !== entry.anchor) {
        column.remove(entry.itemId);
        mounted.delete(id);
      }
    }
    const counts = new Map<string, number>();
    for (const [id, anchor] of notes) {
      const index = counts.get(anchor) ?? 0;
      counts.set(anchor, index + 1);
      if (!mounted.has(id)) {
        const itemId = column.insert(anchor, index, <SideNote noteId={id} />);
        mounted.set(id, { anchor, itemId });
      }
    }
  }
  refresh();
  return blocks.subscribeStructure(refresh);
}
