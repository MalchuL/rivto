/** The journal host owns the two margins and decides which cards share placement. */
import { useLayoutEffect, useState, useSyncExternalStore } from "react";
import type { SideColumn, SideColumnRenderProps } from "@chulane/rivto-page";
import {
  EditorPanel,
  type ReactEditorApi,
  useReactPanel,
  type ReactEditorExtension,
  type SlashCommandContext,
} from "@chulane/rivto-react";
import { ArrowLeft, Bell, MessageSquare, PanelsTopLeft } from "lucide-react";
import { DemoEditorSurface } from "../editor-surface";
import { LAKE_STOP_ID, MORNING_WALK_ID, RAIN_PLAN_ID } from "../journal-content";
import { JOURNAL_PAGE, addSideNote, registerSideNoteTypes, watchSideNotes } from "./side-notes";
import { createCommentThread } from "./comment-thread";
import { createReminderStack } from "./reminder-stack";
import { Forecast, ForecastColumn } from "./forecast";
import "./side-columns.css";

const actions = [
  { id: "comment", title: "Add comment", column: "discussion", icon: MessageSquare },
  { id: "note", title: "Add side note", column: "blocks", icon: PanelsTopLeft },
  { id: "reminders", title: "Add reminders", column: "discussion", icon: Bell },
] as const;

/**
 * Adds one card to the requested anchor. A stack occupies one measured box
 * so opening it moves the following discussion cards as a group.
 *
 * @param column - Borrowed operations for the appropriate margin.
 * @param blockId - Visible or virtualized block in the main journal.
 * @param kind - Card selected by the command or the playground.
 * @param comment - Optional first message of the example thread.
 * @returns Registers the item with a callback scoped to its own removal key.
 * @throws If the column detached or the block left the panel.
 */
function addDiscussionCard(
  column: Pick<SideColumn, "append" | "remove">,
  blockId: string,
  kind: "comment" | "reminders",
  comment?: string,
): void {
  /**
   * Removes this occurrence, including when several cards share an anchor.
   *
   * @returns Leaves the source block and its other cards in place.
   */
  function remove(): void {
    column.remove(itemId);
  }
  const card =
    kind === "comment" ? createCommentThread(comment, remove) : createReminderStack(remove);
  const itemId = column.append(blockId, card);
}

/** Shared runtime actions look up columns only on the panel that invoked the menu. */
export const sideColumnActions: ReactEditorExtension = {
  id: "demo.side-columns",
  /**
   * Registers the same three actions on block handles and in the slash menu.
   *
   * @param editor - Runtime owning the menu and slash registrations.
   * @returns Installs the actions until the extension is released.
   * @throws If a registration is rejected.
   */
  setup(editor) {
    registerSideNoteTypes(editor.blockTypes);
    for (const { id, title, column, icon } of actions) {
      const action = {
        id: `demo.side.${id}`,
        title,
        /**
         * Excludes nested panels, including the independent note editors.
         *
         * @param context - Panel that opened the menu and the clicked block.
         * @returns Whether the panel can display the requested card.
         */
        isAvailable: ({ reactPanel }: SlashCommandContext) =>
          reactPanel.getSurfaceType() === "block" && !!reactPanel.sideColumns.getColumn(column),
        /**
         * Resolves the live registration again after menu interaction.
         *
         * @param context - Invoking panel and captured block ID.
         * @returns Adds a card if the column and anchor are still present.
         * @throws If the side column rejects insertion.
         */
        execute: ({ reactPanel, blockId }: SlashCommandContext) => {
          const target = reactPanel.sideColumns.getColumn(column);
          if (!target || !reactPanel.blocks.hasBlock(blockId)) {
            return;
          }
          if (id === "note") {
            addSideNote(reactPanel.editor, blockId);
          } else {
            addDiscussionCard(target, blockId, id);
          }
        },
      };
      editor.blockContextMenu.register({ ...action, icon, order: 18 });
      editor.slashCommands.register({ ...action, group: "Actions" });
    }
  },
};

/**
 * Positions editable side notes on the left without stretching the journal.
 * On the right, comment threads and expanding reminders share collision
 * handling so each subsequent card clears the previous one. When their stack
 * is taller than its anchor, the Page adds the excess below that block.
 *
 * @param position - Physical edge used by this column for the lifetime of the Page.
 * @returns A stable renderer that uses the Page bridge to position its cards.
 */
function createSideColumn(position: "left" | "right") {
  /**
   * Renders one margin with a consistent width and the Page's block gap between
   * adjacent cards so the next card can start at the top of its own paragraph.
   *
   * @param props - Current snapshot and the Page's bridge.
   * @param props.bridge - Renders the column and registers each measured wrapper.
   * @param props.items - Stored notes or discussion cards in insertion order at each anchor.
   * @returns The selected margin with a stable wrapper per item.
   */
  return function SideColumnView({ bridge, items }: SideColumnRenderProps) {
    return (
      <bridge.Column
        className="demo-margin"
        position={position}
        alignment="top"
        spacing={position === "right" ? "reserve" : "flow"}
        style={{ width: "var(--column-width)", marginInline: "var(--column-gap)" }}
        gap="auto"
      >
        {items.map((item) => (
          <bridge.Item key={item.id} item={item} />
        ))}
      </bridge.Column>
    );
  };
}

const BlockColumn = createSideColumn("left");
const DiscussionColumn = createSideColumn("right");

/**
 * Attaches the sample discussion to the walk in the notebook or the playground.
 *
 * All three columns stay registered while virtualization removes and restores the
 * blocks' DOM. Unmounting the playground releases its registrations from the panel.
 *
 * The notebook keeps the HTML section clear. Its note and thread share the walk
 * paragraph, and the reminders follow beside the lake paragraph. The standalone
 * example keeps the thread on the first row for browser scroll tests.
 *
 * @param props - Choice of sample content for the main document.
 * @param props.journal - Use the notebook anchors instead of the walking itinerary.
 * @returns A Page with the built-in side column layout and example cards.
 * Edgeless mode keeps the registrations on the panel without mounting the cards.
 * @throws If called outside an EditorPanel or a column cannot be registered.
 */
export function SideColumnPage({ journal = false }: { journal?: boolean }) {
  const { blocks, sideColumns, rootBlockId, editor } = useReactPanel();
  useLayoutEffect(() => {
    if (rootBlockId !== JOURNAL_PAGE) {
      return;
    }
    const notes = sideColumns.addColumn("blocks", BlockColumn);
    const discussion = sideColumns.addColumn("discussion", DiscussionColumn);
    const forecast = sideColumns.addColumn("forecast", ForecastColumn);
    if (blocks.hasBlock(RAIN_PLAN_ID)) {
      forecast.append(RAIN_PLAN_ID, <Forecast />);
    }
    const stopNotes = watchSideNotes(editor.blocks, blocks, notes);
    const roots = journal ? [] : blocks.getRootIds();
    const comment = journal ? MORNING_WALK_ID : roots[0];
    const reminders = journal ? LAKE_STOP_ID : roots[5];
    if (comment && blocks.hasBlock(comment)) {
      addDiscussionCard(discussion, comment, "comment", "Can we meet at the trailhead at eight?");
    }
    if (reminders && blocks.hasBlock(reminders)) {
      addDiscussionCard(discussion, reminders, "reminders");
    }
    return () => {
      stopNotes();
      sideColumns.removeColumn(forecast);
      sideColumns.removeColumn(discussion);
      sideColumns.removeColumn(notes);
    };
  }, [blocks, sideColumns, rootBlockId, editor, journal]);

  return <DemoEditorSurface sideColumns={rootBlockId === JOURNAL_PAGE} />;
}

/**
 * Follows changes in the space available for both journal margins.
 *
 * @returns Whether cards should move above the document to avoid horizontal scrolling.
 */
export function useCompactSideColumns() {
  const [viewport] = useState(() => window.matchMedia("(max-width: 980px)"));
  return useSyncExternalStore(
    (notify) => {
      viewport.addEventListener("change", notify);
      return () => viewport.removeEventListener("change", notify);
    },
    () => viewport.matches,
  );
}

/**
 * Keeps all anchors mounted when the margins move above a narrow journal.
 *
 * On a phone the user reads a card at the top even when its anchor is many
 * screens below. Virtualizing that anchor would make the card inert. Switching
 * layout keeps the same panel and item components, including their drafts.
 *
 * @param props - Journal runtime managed by the demo.
 * @param props.editor - Existing editor shared with the independently editable side notes.
 * @param props.compact - Whether both margins appear above the document.
 * @returns The responsive journal panel with its margin controls.
 */
export function SideColumnDemo({ editor, compact }: { editor: ReactEditorApi; compact: boolean }) {
  return (
    <main className="side-demo" data-compact={compact || undefined}>
      <header>
        <a href="./">
          <ArrowLeft size={16} /> Journal
        </a>
        <h1>Side columns</h1>
        <span>
          Right-click a block handle or type <kbd>/</kbd> to add a card
        </span>
      </header>
      <EditorPanel editor={editor} rootBlockId={JOURNAL_PAGE} virtualizePageThreshold={!compact}>
        <SideColumnPage />
      </EditorPanel>
    </main>
  );
}
