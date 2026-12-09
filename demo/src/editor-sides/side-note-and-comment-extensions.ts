/** Installs the Page side layout, editable side notes and comments for one demo editor. */
import { EditorSideRegistry } from "@chulane/rivto-page";
import {
  editorSidesExtension,
  sideBlocksExtension,
  type ReactEditorExtension,
  type EditorSidesExtensionOptions,
} from "@chulane/rivto-react";
import { commentsExtension } from "../extensions/comments/comments";
import { demoSideNotesExtension } from "../extensions/side-notes/side-notes-extension";
import { getDemoPageRootId } from "./side-block-page";
import { DEFAULT_DEMO_SIDE_BLOCK_CONNECTOR_MODE } from "./side-connector-mode";

/** Presentation and registration shared by one demo editor's side extensions. */
type DemoSideBlockOptions = {
  /** Install only the Page action and renderer for comments on the default journal. */
  readonly commentsMenuOnly?: boolean;
  /** Shared type registrations exposed by the journal inspection fixture, when provided. */
  readonly registry?: EditorSidesExtensionOptions["registry"] &
    Pick<EditorSideRegistry, "register">;
};

/**
 * Adds comments and example note renderers to the optional side-block demo.
 *
 * @param options - The demo’s comment controls and optional shared registry.
 * @param options.commentsMenuOnly - Limits comments to their renderer and Page menu action.
 * Omit to also install the comment slash command and Edgeless sidebar.
 * @param options.registry - Shared registry for this demo editor, created by default.
 * @returns Editor sides, editable note storage and commands, and comment registrations.
 */
export function demoSideBlockExtensions({
  commentsMenuOnly,
  registry = new EditorSideRegistry(),
}: DemoSideBlockOptions): ReactEditorExtension[] {
  return [
    sideBlocksExtension(),
    editorSidesExtension({
      getPageRootId: getDemoPageRootId,
      registry,
      defaultWidth: 220,
      layout: { connectors: DEFAULT_DEMO_SIDE_BLOCK_CONNECTOR_MODE },
    }),
    demoSideNotesExtension(registry),
    commentsExtension({
      registry,
      getPageRootId: getDemoPageRootId,
      author: { id: "demo-user", name: "Demo User" },
      menuOnly: commentsMenuOnly,
    }),
  ];
}
