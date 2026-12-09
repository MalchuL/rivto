/** Registers the side-note renderer, document container and Page creation actions. */
import type { BlockInput } from "@chulane/document-model";
import type { BlockRendererProps, EditorSideRegistry } from "@chulane/rivto-page";
import {
  ContainerBlockBehavior,
  useBlockSelectionAnchor,
  type ReactEditorApi,
  type ReactEditorExtension,
  type SlashCommandContext,
} from "@chulane/rivto-react";
import { getDemoPageRootId } from "../../editor-sides/side-block-page";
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
 * Prepared documents use their explicit page root. Unprepared documents retain
 * the original unscoped top-level behavior used by lightweight side renderers.
 *
 * @param context - Current panel, its fixed document editor, and the captured block identity.
 * @returns Whether side-block creation UI may appear in this occurrence.
 */
function canAnchorSideNote({ reactPanel, blockId }: SlashCommandContext): boolean {
  const document = reactPanel.editor.getDocument();
  return (
    reactPanel.rootBlockId === getDemoPageRootId(document) && document.blocks.hasBlock(blockId)
  );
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
      execute: ({ reactPanel, blockId }) => {
        createSideNote(reactPanel.editor, blockId, placement, "flow");
      },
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
 * Registers the demo note renderer and container alongside the commands and menu actions that create notes.
 *
 * @param registry - Registration capability shared with the side-block view.
 * @returns The extension owning the note renderer, container, command and menu registrations.
 */
export function demoSideNotesExtension(
  registry: Pick<EditorSideRegistry, "register">,
): ReactEditorExtension {
  return {
    id: "demo.side-notes",
    /**
     * Registers note presentation and creation actions for this editor.
     *
     * @param editor - Editor whose active extension captures the manager registrations.
     * @returns Binds the external side registration to the same extension lifetime.
     */
    setup: (editor) => {
      editor.extensions.registerCleanup(
        registry.register({
          type: "note",
          render: SideNote,
          layout: { layers: ["notes"], offset: 0 },
        }),
      );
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
        execute: ({ reactPanel, blockId }) => {
          createSideNote(reactPanel.editor, blockId, "right", "flow");
        },
      });
      editor.slashCommands.register({
        id: "side-note.full",
        title: "Full-width note",
        group: "Actions",
        isAvailable: canAnchorSideNote,
        execute: ({ reactPanel, blockId }) => {
          createSideNote(reactPanel.editor, blockId, "full", "reserve");
        },
      });
      registerSideNoteMenu(editor.blockContextMenu);
    },
  };
}
