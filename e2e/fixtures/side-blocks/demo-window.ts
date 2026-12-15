/** Browser contracts used to inspect the demo from side-block scenarios. */
import type { SideLayoutController } from "@chulane/rivto-page";
import type { DocumentEditorAPI } from "@chulane/rivto";
import type {
  ReactEditorApi,
  getSideBlockPage,
  createEditableSideBlock,
  DocumentSideNodeStore,
} from "@chulane/rivto-react";

/**
 * Browser handle exposed by the mounted side-block demo.
 *
 * The same route supplies the anchor and card editor, the Page layout controller
 * used by offset scenarios and the shared node order read by column scenarios.
 */
interface SideBlockDemo {
  /** Renders the same column component used by the demo at the requested edge. */
  readonly createElement: typeof import("react").createElement;
  /** Page column rendered by test-owned layout registrations. */
  readonly SideColumn: typeof import("@chulane/rivto-page").SideColumn;
  /** Demo styling function for placement, width and horizontal offset. */
  readonly sideColumnStyle: typeof import("@chulane/rivto-page").sideColumnStyle;
  /** Document editor owning the anchor and cards, including their editable content subtrees. */
  readonly editor: DocumentEditorAPI;
  /** React behavior registries used by browser interaction checks. */
  readonly reactEditor: ReactEditorApi;
  /** Columns attached to the mounted Page, owned by its view. */
  readonly sideLayout: Pick<SideLayoutController, "addColumn" | "removeColumn" | "register">;
  /** Reads the persisted association and its ordered column membership. */
  readonly sideNodeStore: Pick<DocumentSideNodeStore, "getColumn" | "getNode" | "insert">;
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
