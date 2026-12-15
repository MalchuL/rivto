/** Installs the Page side layout, editable side notes and comments for one demo editor. */
import { demoColumnsExtension, type DemoLayoutRef } from "./side-columns";
import { sideBlocksExtension, type ReactEditorExtension } from "@chulane/rivto-react";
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
    demoColumnsExtension(inspection),
    demoSideNotesExtension(),
    commentsExtension({
      author: { id: "demo-user", name: "Demo User" },
      menuOnly: commentsMenuOnly,
    }),
  ];
}

/**
 * Selects editable notes and Page comments for the journal, multi-editor and synced routes.
 *
 * The sideBlocks query parameter also enables the Page comment slash command.
 *
 * @param showExamples - Whether the default journal displays side-note examples. Defaults to false.
 * @param inspection - Live handle to the Page layout shared with the demo inspection fixture.
 * @returns The full note and comment setup, only the playground columns for custom comments, or an empty list.
 */
export function routeSideBlockExtensions(
  showExamples = false,
  inspection?: DemoLayoutRef,
): ReactEditorExtension[] {
  if (!demoSideBlocksEnabled(showExamples)) {
    return new URLSearchParams(window.location.search).has("test_features")
      ? [demoColumnsExtension(inspection)]
      : [];
  }
  const commentsMenuOnly = !new URLSearchParams(window.location.search).has("sideBlocks");
  return demoSideBlockExtensions({ commentsMenuOnly, inspection });
}

/**
 * Reports whether the active demo route installs editable side blocks.
 *
 * @param showExamples - Whether the default journal includes its side-note examples.
 * @returns Whether the host must prepare and display the document's page scope.
 */
export function demoSideBlocksEnabled(showExamples = false): boolean {
  return showExamples || new URLSearchParams(window.location.search).has("sideBlocks");
}
