/** Shares the document adapter between mounted Page layouts and browser inspection. */
import { createSideBlockStore, type DocumentSideNodeStore } from "@chulane/rivto-react";
import { SIDE_NOTE_CONTAINER_TYPE, SIDE_NOTE_TYPE } from "../extensions/side-notes/side-note-model";

/** All panels borrowing the same editor share its adapter and removal policy. */
type SideBlockEditor = Parameters<typeof createSideBlockStore>[0];
const stores = new WeakMap<SideBlockEditor, DocumentSideNodeStore>();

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
export function getDemoSideStore(editor: SideBlockEditor): DocumentSideNodeStore {
  const existing = stores.get(editor);
  if (existing) {
    return existing;
  }
  const store = createSideBlockStore(editor, { [SIDE_NOTE_TYPE]: SIDE_NOTE_CONTAINER_TYPE });
  stores.set(editor, store);
  return store;
}
