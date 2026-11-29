import { useCallback, useSyncExternalStore } from "react";
import type { ViewState, ViewStateUpdate } from "@chulane/rivto-utils";
import { useBlockEditorController } from "./use-block-editor-controller";

/**
 * Subscribes to one block's transient view state and binds updates to its ID.
 *
 * Transient data survives virtualization and view remounts. The adapter
 * supplies block membership and observes removal. Controller destruction
 * clears all values. Replace the state object to publish changes, and store
 * values that need no separate disposal.
 *
 * @param blockId - Stable block identity.
 * @returns The current snapshot (a stable empty object when absent) and a
 * setter that stays stable while the controller and ID stay the same. The
 * setter accepts a replacement or a function of the latest stored snapshot.
 * @throws If called outside a block editor scope.
 */
export function useBlockViewState(
  blockId: string,
): readonly [ViewState, (update: ViewStateUpdate) => void] {
  const { viewState } = useBlockEditorController();
  const subscribe = useCallback(
    (listener: () => void) => viewState.subscribe(blockId, listener),
    [viewState, blockId],
  );
  const getSnapshot = useCallback(() => viewState.get(blockId), [viewState, blockId]);
  const setState = useCallback(
    (update: ViewStateUpdate) => viewState.set(blockId, update),
    [viewState, blockId],
  );
  return [useSyncExternalStore(subscribe, getSnapshot, getSnapshot), setState];
}
