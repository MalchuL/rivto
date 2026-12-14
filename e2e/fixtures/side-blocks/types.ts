/** Browser contracts used to inspect the demo from side-block scenarios. */
import type { SideLayoutController } from "@chulane/rivto-page";
import type { DocumentEditorAPI } from "@chulane/rivto";
import type { ReactEditorApi } from "@chulane/rivto-react";
import type { getSideBlockPage } from "../../../demo/src/editor-sides/side-block-page";
import type { createEditableSideBlock } from "../../../demo/src/editor-sides/create-editable-side-block";
import type { SideNodeStore } from "../../../demo/src/editor-sides/side-node-store";

/**
 * Browser handle exposed by the mounted side-block demo.
 *
 * The same route supplies the anchor and card editor, the Page layout controller
 * used by offset scenarios and the persisted width overrides read by resize scenarios.
 */
interface SideBlockDemo {
  /** Document editor owning the anchor and cards, including their persisted width overrides. */
  readonly editor: DocumentEditorAPI;
  /** React behavior registries used by browser interaction checks. */
  readonly reactEditor: ReactEditorApi;
  /** Columns attached to the mounted Page, owned by its view. */
  readonly sideLayout: Pick<SideLayoutController, "addColumn" | "removeColumn" | "getColumn">;
  /** Reads the persisted association and its current per-note width override. */
  readonly sideNodeStore: Pick<SideNodeStore, "getColumn" | "getNode" | "insert">;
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
   * @param input - Anchor, location, content kind, and ordinary container subtree.
   * @returns The created side-block record with its container root ID.
   * @throws If the page, anchor, layout, or container is invalid.
   */
  readonly createEditableSideBlock: typeof createEditableSideBlock;
}

/** Window fields installed by the demo route for inspecting its mounted side-block editor. */
export type SideBlockDemoWindow = typeof window & {
  /** Current demo editor and its scoped-page fixture helpers. */
  readonly __rivtoDemo: SideBlockDemo;
};
