/** Scopes a Page panel to an editable side container in the shared document. */
import type { ReactNode } from "react";
import { EditorPanel } from "../../../panels/editor-panel/editor-panel";
import { useReactPanel } from "../../../hooks";
import { usePageVirtualization } from "../../../hooks/editor/use-page-virtualization";
import { SurfaceBoundary } from "../../../surfaces/surface";

/**
 * Selects no element tree for Page-only side panels.
 *
 * Persisted element IDs are nonempty, so this cannot collide with document data.
 * This sentinel depends on that validation; use an explicit scope contract if empty IDs become legal.
 */
const ABSENT_ELEMENT_SCOPE = "";

/** Side-block collection and its extension-owned presentation. */
export type SideBlockEditorProps = {
  /** Document block whose children form this panel's root list. */
  readonly rootBlockId: string;
  /** Cards rendered inside the panel. */
  readonly children: ReactNode;
};

/**
 * Binds an independent panel to one side-block collection.
 *
 * Mounts the current editor extension UI around the side panel's content.
 * SurfaceBoundary composes the current extension components around the rendered side cards.
 *
 * @param props - Collection and cards displayed by the panel.
 * @param props.rootBlockId - Document block whose children appear in the side panel.
 * @param props.children - Rendered side cards.
 * @returns A panel with its registered extension UI; its surface registers the DOM root.
 * @throws If rendered outside a parent editor panel.
 */
export function SideBlockEditor({ rootBlockId, children }: SideBlockEditorProps) {
  const host = useReactPanel();
  const virtualization = usePageVirtualization();
  return (
    <EditorPanel
      editor={host.editor}
      rootBlockId={rootBlockId}
      rootElementId={ABSENT_ELEMENT_SCOPE}
      virtualizePageThreshold={virtualization.threshold}
      virtualizePageOverscan={virtualization.overscan}
    >
      <SurfaceBoundary type="block">
        <div>{children}</div>
      </SurfaceBoundary>
    </EditorPanel>
  );
}
