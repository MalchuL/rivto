/** Registers the side-note renderer, document container and Page creation actions. */
import { useLayoutEffect } from "react";
import type { BlockInput } from "@chulane/document-model";
import type { BlockRendererProps } from "@chulane/rivto-page";
import {
  ContainerBlockBehavior,
  useBlockSelectionAnchor,
  useReactPanel,
  type ReactEditorApi,
  type ReactEditorExtension,
  type SlashCommandContext,
} from "@chulane/rivto-react";
import { getDemoSideStore } from "../../editor-sides/side-columns";
import { getDemoColumn, type NoteColumnId } from "../../editor-sides/column-options";
import { SideNote } from "./view/side-note";
import { appearanceSchema, createSideNote, SIDE_NOTE_CONTAINER_TYPE } from "./side-note-model";

/** Applies shared container behavior to the document root of a side note. */
class SideNoteContainerBehavior extends ContainerBlockBehavior {
  /**
   * Selects the registered side-note container for shared container behavior.
   *
   * @param context - Block being evaluated by the behavior registry.
   * @returns Whether this block is a side-note container.
   */
  isAvailable(context: BlockInput): boolean {
    return context.type === SIDE_NOTE_CONTAINER_TYPE;
  }
}

/**
 * Provides selectable content when a side-note container is displayed directly.
 *
 * Normal side-note panels display the container's children instead of the root.
 *
 * @param props - Identity of the container being rendered.
 * @param props.blockId - Persisted container block ID.
 * @returns A selection anchor for the container's content region.
 */
function SideNoteContainer({ blockId }: BlockRendererProps) {
  const anchor = useBlockSelectionAnchor(blockId);
  return <div {...anchor}>Side note</div>;
}

/**
 * Reports whether the captured block can anchor a note in the current page occurrence.
 *
 * Only the mounted authored Page has a layout. Its nested note editors and
 * embedded block occurrences have no access to those column registrations.
 *
 * @param context - Current panel, its fixed document editor, and the captured block identity.
 * @returns Whether side-block creation UI may appear in this occurrence.
 */
function canAnchorSideNote({ reactPanel, blockId }: SlashCommandContext): boolean {
  return !!reactPanel.sideLayout && reactPanel.editor.getDocument().blocks.hasBlock(blockId);
}

/**
 * Adds a note through the column of the Page where the command was invoked.
 *
 * @param context - Invoking panel and captured block.
 * @param columnId - Stable column key selected by the command.
 * @returns Creates the note and its document container together if the Page is still mounted.
 * @throws If the anchor is stale or the document rejects a write.
 */
function addNote({ reactPanel, blockId }: SlashCommandContext, columnId: NoteColumnId) {
  if (reactPanel.sideLayout) {
    createSideNote(reactPanel.editor, blockId, columnId, { layout: reactPanel.sideLayout });
  }
}

/**
 * Registers the two side-note placement actions and their separator in the Page block menu.
 *
 * @param menu - Registry whose active extension owns these menu entries.
 * @returns Installs each entry for the note extension's lifetime.
 */
function registerSideNoteMenu(menu: Pick<ReactEditorApi["blockContextMenu"], "register">): void {
  /**
   * Restricts context-menu actions to editable anchors on the block surface.
   *
   * @param context - The captured block and panel where the menu opened.
   * @returns Whether to offer note placement at the captured block.
   */
  const canAddFromMenu = (context: SlashCommandContext) =>
    context.reactPanel.getSurfaceType() === "block" && canAnchorSideNote(context);
  for (const placement of ["left", "right"] as const) {
    menu.register({
      id: `side-note.${placement}`,
      title: `Add note to ${placement}`,
      order: 16,
      /**
       * Restricts note creation to document blocks in the page panel.
       *
       * @param context - Panel and clicked block captured when the menu opened.
       * @returns Whether the clicked block can anchor a visible note.
       */
      isAvailable: canAddFromMenu,
      /**
       * Creates an editable note beside the clicked block.
       *
       * @param context - Panel and clicked block captured when the menu opened.
       * @returns Creates a flowing note in the invoking document.
       * @throws If the document rejects the side-block data.
       */
      execute: (context) => addNote(context, `${placement}-notes`),
    });
  }
  menu.register({
    id: "separator.side-notes",
    title: "Side notes",
    kind: "separator",
    order: 17,
    /**
     * Shows the separator only when the note actions are available.
     *
     * @param context - Panel and clicked block captured when the menu opened.
     * @returns Whether the clicked block can anchor a visible note.
     */
    isAvailable: canAddFromMenu,
  });
}

/**
 * Registers the note renderer in the Page's active columns, including shared discussions.
 *
 * Extra reserve and overlay columns have no creation menu. Wait for their first
 * stored item before mounting them, including items loaded from another peer.
 * Removing the extension releases only its renderers and pending subscriptions.
 *
 * @returns No direct markup. The column mounts each note by its stored ID.
 */
function NoteColumns() {
  const panel = useReactPanel();
  useLayoutEffect(() => {
    const { sideLayout, editor } = panel;
    if (!sideLayout) {
      return;
    }
    const store = getDemoSideStore(editor);
    const register = (id: NoteColumnId) =>
      getDemoColumn(sideLayout, id).register({
        type: "note",
        render: SideNote,
        resizable: true,
      });
    const dispose = (["discussion", "left-notes", "right-notes", "after"] as const).map(register);
    for (const id of ["left", "right", "overlay"] as const) {
      if (store.getColumn(id).blocks.size) {
        dispose.push(register(id));
        continue;
      }
      const unsubscribe = store.subscribeColumn(id, () => {
        if (store.getColumn(id).blocks.size) {
          unsubscribe();
          dispose.push(register(id));
        }
      });
      dispose.push(unsubscribe);
    }
    return () => {
      for (const release of dispose) {
        release();
      }
    };
  }, [panel]);
  return null;
}

/**
 * Installs the demo note renderer and container alongside the commands and menu actions that create notes.
 *
 * The displayed locations are borrowed from the host's Page columns.
 *
 * @returns The extension owning the note renderer, container, command and menu registrations.
 */
export function demoSideNotesExtension(): ReactEditorExtension {
  return {
    id: "demo.side-notes",
    /**
     * Registers note presentation and creation actions for this editor.
     *
     * @param editor - Editor whose active extension captures the manager registrations.
     * @returns Binds mounted note contributions to the same extension lifetime.
     */
    setup: (editor) => {
      editor.extensions.mount(NoteColumns, "afterSurface");
      editor.blockTypes.register({
        definition: {
          type: SIDE_NOTE_CONTAINER_TYPE,
          title: "Side note",
          propSchema: appearanceSchema,
        },
        render: SideNoteContainer,
        behavior: new SideNoteContainerBehavior(),
      });
      editor.slashCommands.register({
        id: "side-note.flow",
        title: "Side note (flow)",
        group: "Actions",
        isAvailable: canAnchorSideNote,
        execute: (context) => addNote(context, "right-notes"),
      });
      editor.slashCommands.register({
        id: "side-note.full",
        title: "Full-width note",
        group: "Actions",
        isAvailable: canAnchorSideNote,
        execute: (context) => addNote(context, "after"),
      });
      registerSideNoteMenu(editor.blockContextMenu);
    },
  };
}
