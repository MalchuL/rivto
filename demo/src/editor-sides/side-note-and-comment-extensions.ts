/** Installs the Page side layout, editable side notes and comments for one demo editor. */
import { demoColumnsExtension, type DemoLayoutRef } from "./side-columns";
import { sideBlocksExtension } from "./side-blocks-extension";
import type { ReactEditorExtension } from "@chulane/rivto-react";
import { commentsExtension } from "../extensions/comments/comments";
import { demoSideNotesExtension } from "../extensions/side-notes/side-notes-extension";

/** Presentation and registration shared by one demo editor's side extensions. */
type DemoSideBlockOptions = {
  /** Install only the Page action and renderer for comments on the default journal. */
  readonly commentsMenuOnly?: boolean;
  /** Current Page layout exposed by the journal inspection fixture, when provided. */
  readonly inspection?: DemoLayoutRef;
};

/**
 * Adds comments and example note renderers to the optional side-block demo.
 *
 * @param options - The demo’s comment controls and optional inspection handle.
 * @param options.commentsMenuOnly - Limits comments to their renderer and Page menu action.
 * Omit to also install the Page comment slash command.
 * @param options.inspection - Optional live reference to the journal's mounted layout.
 * @returns Editor sides, editable note storage and commands, and comment registrations.
 */
export function demoSideBlockExtensions({
  commentsMenuOnly,
  inspection,
}: DemoSideBlockOptions): ReactEditorExtension[] {
  return [
    sideBlocksExtension(),
    ...(inspection ? [demoColumnsExtension(inspection)] : []),
    demoSideNotesExtension(),
    commentsExtension({
      author: { id: "demo-user", name: "Demo User" },
      menuOnly: commentsMenuOnly,
    }),
  ];
}
