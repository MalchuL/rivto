/** The host chooses how named document columns look in a particular Page. */
import { useLayoutEffect } from "react";
import {
  useReactPanel,
  type ReactEditorApi,
  type ReactEditorExtension,
  type ReactPanelApi,
} from "@chulane/rivto-react";
import { getStoredSideNoteContainer } from "../extensions/side-notes/side-note-model";
import { demoColumns } from "./column-options";
import { SideNodeStore } from "./side-node-store";

type Layout = NonNullable<ReactPanelApi["sideLayout"]>;

/** Optional live reference to the columns of the inspected journal Page. */
export type DemoLayoutRef = { current?: Layout };

/** All panels borrowing the same editor share its adapter and removal policy. */
type SideBlockEditor = Pick<ReactEditorApi, "getDocument"> & {
  readonly blocks: Pick<ReactEditorApi["blocks"], "removeBlock">;
};
const stores = new WeakMap<SideBlockEditor, SideNodeStore>();

/**
 * Binds the demo's side-node adapter to its owning document editor.
 *
 * Explicit removal and clear run the cleanup inside the adapter's history batch.
 * A stale reference must never delete a block moved outside side-note storage.
 * Column subscriptions end on unmount. The adapter shares the document’s node cache.
 *
 * @param editor - Fixed document editor shared by this view and other occurrences.
 * @returns The same adapter for all operations on this editor.
 */
export function getDemoSideStore(editor: SideBlockEditor): SideNodeStore {
  const existing = stores.get(editor);
  if (existing) {
    return existing;
  }
  const document = editor.getDocument();
  const store = new SideNodeStore(document, ({ type, data }) => {
    if (type !== "note" || !data || typeof data !== "object" || !("rootBlockId" in data)) {
      return;
    }
    const root = data.rootBlockId;
    if (typeof root === "string" && getStoredSideNoteContainer(document, root)) {
      editor.blocks.removeBlock(root);
    }
  });
  stores.set(editor, store);
  return store;
}

/**
 * Installs host columns before extensions mount and optionally exposes the Page for inspection.
 *
 * @param inspection - Optional live handle for the playground's primary journal.
 * @returns Extension releasing the handle and columns when the Page is detached.
 */
export function demoColumnsExtension(inspection?: DemoLayoutRef): ReactEditorExtension {
  /**
   * Creates each column once per Page, ignoring nested panels and other surfaces.
   *
   * The document stores membership and order. Renderers register independently
   * of these columns, so removing one extension preserves another's entries.
   * The standalone comment playground only uses the right column.
   *
   * @returns No additional presentation.
   */
  function DemoColumns() {
    const panel = useReactPanel();
    useLayoutEffect(() => {
      const { sideLayout } = panel;
      if (!sideLayout) {
        return;
      }
      const renderers = panel.rootBlockId ? demoColumns : { right: demoColumns.right };
      const columns = Object.entries(renderers).map(([id, render]) =>
        sideLayout.addColumn({ id, render }),
      );
      if (inspection) {
        inspection.current = sideLayout;
      }
      return () => {
        for (const column of columns) {
          sideLayout.removeColumn(column);
        }
        if (inspection?.current === sideLayout) {
          inspection.current = undefined;
        }
      };
    }, [panel]);
    return null;
  }
  return {
    id: "demo.side-columns",
    /**
     * Registers column setup and the inspector in the current surface's panel context.
     *
     * @param editor - Editor owning this demo extension's surface registrations.
     * @returns Installs the columns and inspector until the extension is removed.
     */
    setup: (editor) => {
      editor.extensions.mount(DemoColumns, "beforeSurface");
    },
  };
}
