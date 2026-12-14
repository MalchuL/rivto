/** The host chooses how named document columns look in a particular Page. */
import { useLayoutEffect } from "react";
import {
  useReactPanel,
  type ReactEditorApi,
  type ReactEditorExtension,
  type ReactPanelApi,
} from "@chulane/rivto-react";
import { getStoredSideNoteContainer } from "../extensions/side-notes/side-note-model";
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
 * Publishes the inspected Page's layout while the host surface is attached.
 *
 * @param inspection - Live handle for the playground's primary journal.
 * @returns Extension installing and releasing the handle with the lifetime of the Page.
 */
export function demoColumnsExtension(inspection: DemoLayoutRef): ReactEditorExtension {
  /**
   * Tracks the live layout for this Page, ignoring nested panels and other surfaces.
   *
   * @returns No additional presentation.
   */
  function InspectColumns() {
    const panel = useReactPanel();
    useLayoutEffect(() => {
      const { sideLayout } = panel;
      if (!sideLayout) {
        return;
      }
      inspection.current = sideLayout;
      return () => {
        if (inspection.current === sideLayout) {
          inspection.current = undefined;
        }
      };
    }, [panel]);
    return null;
  }
  return {
    id: "demo.side-columns",
    /**
     * Registers the inspector in the current surface's panel context.
     *
     * @param editor - Editor owning this demo extension's surface registrations.
     * @returns Installs the inspector until the extension is removed.
     */
    setup: (editor) => {
      editor.extensions.mount(InspectColumns, "afterSurface");
    },
  };
}
