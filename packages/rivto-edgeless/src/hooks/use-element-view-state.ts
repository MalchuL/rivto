import { useCallback, useSyncExternalStore } from "react";
import type { ViewState, ViewStateUpdate } from "@chulane/rivto-utils";
import { useCanvasEditor } from "../components/canvas-editor-provider";

/**
 * Subscribes to one projected element's transient view state and binds updates to its ID.
 *
 * Values survive viewport culling. Removing the element from the scene or
 * disposing the canvas clears them. A disconnected editor keeps its last scene
 * until the source refreshes it on reconnect. Writes to detached creation
 * previews have no effect. Borrow the setter within the surface. Replace the
 * state object to publish changes, and store only values that need no separate
 * disposal.
 *
 * @param elementId - Stable element ID in the receiving scene.
 * @returns The current snapshot (a stable empty object when absent) and a
 * setter that stays stable while the canvas and ID stay the same. The setter
 * accepts a replacement or a function of the latest stored snapshot.
 * @throws If called outside CanvasEditorProvider.
 */
export function useElementViewState(
  elementId: string,
): readonly [ViewState, (update: ViewStateUpdate) => void] {
  const editor = useCanvasEditor();
  if (!editor) {
    throw new Error("Element view state requires CanvasEditorProvider");
  }
  const { viewState } = editor.canvas;
  const subscribe = useCallback(
    (listener: () => void) => viewState.subscribe(elementId, listener),
    [viewState, elementId],
  );
  const getSnapshot = useCallback(() => viewState.get(elementId), [viewState, elementId]);
  const setState = useCallback(
    (update: ViewStateUpdate) => viewState.set(elementId, update),
    [viewState, elementId],
  );
  return [useSyncExternalStore(subscribe, getSnapshot, getSnapshot), setState];
}
