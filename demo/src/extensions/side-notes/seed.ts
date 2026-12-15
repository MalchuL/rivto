/** Seeds example notes in the default journal after its host has prepared the Page root. */
import { getSideBlockPage } from "../../editor-sides/side-block-page";
import type { ReactEditorApi } from "@chulane/rivto-react";
import { createSideNote } from "./side-note-model";

/** Operations used to create the note association and its document subtree. */
type SideBlockDemoEditor = Parameters<typeof createSideNote>[0] & {
  /** Combines editable creation with the page-child read used by demo seeding. */
  readonly blocks: Pick<ReactEditorApi["blocks"], "getChildIds">;
};

/**
 * Adds a left flow note and a right note sharing space with comments on the first journal block.
 *
 * @param editor - Borrowed editor whose journal has already been seeded.
 * @returns Creates the example records when a root block exists.
 * @throws If the host has not prepared the side-block page.
 */
export function seedDemoSideBlocks(editor: SideBlockDemoEditor): void {
  const topology = getSideBlockPage(editor.getDocument());
  if (!topology) {
    throw new Error("Prepare the side-block page before seeding demo side blocks");
  }
  const blockAnchorId = editor.blocks.getChildIds(topology.pageRootId)[0];
  if (!blockAnchorId) {
    return;
  }
  createSideNote(editor, blockAnchorId, "left-notes", { content: "A note on the left." });
  createSideNote(editor, blockAnchorId, "right", { content: "A note on the right." });
}
