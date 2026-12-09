/** React subscription to document-owned editor sides. */
import type { EditorSide } from "@chulane/rivto-page";
import type { DocumentModel } from "@chulane/document-model";
import { useCallback, useMemo, useSyncExternalStore } from "react";
import { getEditorSides } from "../editor-sides-store";
import type { EditorSideReader } from "../types";

/** Change subscription and namespace reads borrowed from a document. */
interface ObservableEditorSideReader extends EditorSideReader {
  /**
   * Observes changes to the document containing the editor sides.
   *
   * @param listener - Callback invoked when document data changes.
   * @returns Disposer removing this listener.
   */
  readonly subscribe: DocumentModel["subscribe"];
}

/**
 * Subscribes to detached editor sides for one borrowed document.
 *
 * The serialized snapshot remains stable across unrelated document changes.
 *
 * @param document - Document supplying plugin data and change notifications.
 * @returns Current valid editor sides in their persisted display order.
 */
export function useEditorSides(document: ObservableEditorSideReader): readonly EditorSide[] {
  const subscribe = useCallback((listener: () => void) => document.subscribe(listener), [document]);
  const getSnapshot = useCallback(() => JSON.stringify(getEditorSides(document)), [document]);
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return useMemo(() => JSON.parse(snapshot) as EditorSide[], [snapshot]);
}
