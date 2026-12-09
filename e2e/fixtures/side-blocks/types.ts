/** Browser contracts used to inspect the demo from side-block scenarios. */
import type { EditorSideRegistry } from "@chulane/rivto-page";
import type { DocumentEditorAPI } from "@chulane/rivto";
import type {
  ReactEditorApi,
  createEditableSideBlock,
  getEditorSide,
  getSideBlockPage,
} from "@chulane/rivto-react";

/**
 * Browser handle exposed by the mounted side-block demo.
 *
 * The same route supplies the anchor and card editor, the renderer registry
 * used by offset scenarios and the persisted width overrides read by resize scenarios.
 */
interface SideBlockDemo {
  /** Document editor owning the anchor and cards, including their persisted width overrides. */
  readonly editor: DocumentEditorAPI;
  /** React behavior registries used by browser interaction checks. */
  readonly reactEditor: ReactEditorApi;
  /** Demo-owned registry used by the mounted side-block layout. */
  readonly editorSideRegistry: Pick<EditorSideRegistry, "register">;
  /** Reads the persisted association and its current per-note width override. */
  readonly getEditorSide: typeof getEditorSide;
  /**
   * Reads the scoped roots prepared for one document.
   *
   * @param document - Document whose persisted side-block topology is inspected.
   * @returns Valid page and storage roots, or undefined when the document is unprepared.
   */
  readonly getSideBlockPage: typeof getSideBlockPage;
  /**
   * Creates a side-block record and its storage-root container together.
   *
   * @param editor - Editor borrowing the already prepared document.
   * @param input - Anchor, layout, renderer, and ordinary container subtree.
   * @returns The created side-block record with its container root ID.
   * @throws If the page, anchor, layout, or container is invalid.
   */
  readonly createEditableSideBlock: typeof createEditableSideBlock;
}

/** Window fields installed by the demo route for inspecting its mounted side-block editor. */
export interface SideBlockDemoWindow extends Window {
  /** Current demo editor and its scoped-page fixture helpers. */
  readonly __rivtoDemo: SideBlockDemo;
}
