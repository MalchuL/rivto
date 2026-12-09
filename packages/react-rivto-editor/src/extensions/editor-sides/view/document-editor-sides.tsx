import { EditorSides, type EditorSidesProps } from "@chulane/rivto-page";
import { useCallback } from "react";
import { useReactPanel } from "../../../hooks";
import {
  deleteEditorSide,
  updateEditorSideData,
  updateEditorSideWidth,
} from "../editor-sides-store";
import { useEditorSides } from "./use-editor-sides";

/** Inputs borrowed by one eligible Page occurrence. */
type DocumentEditorSidesProps = Pick<
  EditorSidesProps,
  "registry" | "layout" | "defaultWidth" | "root" | "children"
>;

/**
 * Subscribes to the current document and binds Page's mutations to its history.
 *
 * Resize callbacks retain their identity across content edits during an active gesture.
 *
 * @param props - Current Page occurrence and presentation settings.
 * @param props.root - Mounted Page surface that owns the anchors, or null until it attaches.
 * @param props.registry - Shared read-only access to renderer registrations.
 * @param props.layout - Optional positioning rules for each side column.
 * @param props.defaultWidth - Optional preferred width in CSS pixels.
 * @param props.children - Existing Page surface and extensions.
 * @returns The Page and its independently interactive side-content layer.
 */
export function DocumentEditorSides({
  root,
  registry,
  layout,
  defaultWidth,
  children,
}: DocumentEditorSidesProps) {
  const document = useReactPanel().getDocument();
  const sides = useEditorSides(document);
  const onUpdateData = useCallback(
    (id: string, data: unknown) => updateEditorSideData(document, id, data),
    [document],
  );
  const onUpdateWidth = useCallback(
    (id: string, width: number) => updateEditorSideWidth(document, id, width),
    [document],
  );
  const onRemove = useCallback((id: string) => deleteEditorSide(document, id), [document]);
  return (
    <EditorSides
      root={root}
      sides={sides}
      registry={registry}
      layout={layout}
      defaultWidth={defaultWidth}
      onUpdateData={onUpdateData}
      onUpdateWidth={onUpdateWidth}
      onRemove={onRemove}
    >
      {children}
    </EditorSides>
  );
}
