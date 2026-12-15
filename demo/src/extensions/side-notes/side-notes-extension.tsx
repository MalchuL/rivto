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
import type { NoteColumnId } from "../../editor-sides/column-options";
import { SideNote } from "./view/side-note";
import {
  sideNoteAppearanceSchema,
  createSideNote,
  SIDE_NOTE_CONTAINER_TYPE,
  SIDE_NOTE_TYPE,
} from "./side-note-model";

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
 * Registers the right and full-width note commands for the active extension.
 *
 * @param commands - Slash command registry borrowed during setup.
 * @returns Adds both placements using the same anchor check and insertion policy.
 * @throws If either command ID is already registered.
 */
function registerSideNoteCommands(
  commands: Pick<ReactEditorApi["slashCommands"], "register">,
): void {
  for (const [id, title, column] of [
    ["side-note.right", "Side note (right)", "right"],
    ["side-note.full", "Full-width note", "after"],
  ] as const) {
    commands.register({
      id,
      title,
      group: "Actions",
      isAvailable: canAnchorSideNote,
      /**
       * Inserts a note in the column selected by this command.
       *
       * @param context - Invoking Page panel and captured block identity.
       * @returns Creates the editable subtree and side record if the layout is mounted.
       * @throws If the anchor is stale or the document rejects the write.
       */
      execute: (context) => addNote(context, column),
    });
  }
}

/**
 * Registers the two side-note placement actions and their separator in the Page block menu.
 *
 * @param menu - Registry whose active extension owns these menu entries.
 * @returns Installs each entry for the note extension's lifetime.
 * @throws If a menu entry conflicts with an existing registration.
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
      execute: (context) => addNote(context, placement === "right" ? "right" : "left-notes"),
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
 * Registers the note renderer once for all current and future Page columns.
 *
 * The host owns the shared right column and any other note locations. Unregistering
 * the renderer hides notes without deleting their subtrees or affecting comments.
 *
 * @returns No direct markup. The layout mounts each note by its stored ID.
 * @throws Outside a panel or if another renderer already owns this type.
 */
function NoteRenderer() {
  const panel = useReactPanel();
  useLayoutEffect(
    () =>
      panel.sideLayout?.register({
        type: SIDE_NOTE_TYPE,
        render: SideNote,
      }),
    [panel],
  );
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
     * @throws If a block type, action or mounted contribution cannot be registered.
     */
    setup: (editor) => {
      editor.extensions.mount(NoteRenderer, "afterSurface");
      editor.blockTypes.register({
        definition: {
          type: SIDE_NOTE_CONTAINER_TYPE,
          title: "Side note",
          propSchema: sideNoteAppearanceSchema,
        },
        render: SideNoteContainer,
        behavior: new SideNoteContainerBehavior(),
      });
      registerSideNoteCommands(editor.slashCommands);
      registerSideNoteMenu(editor.blockContextMenu);
    },
  };
}
