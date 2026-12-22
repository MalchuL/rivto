import { RegisteredSurface, PageSurface, useEditorMode } from "@chulane/rivto-react";

/**
 * Renders the presentation selected on this document's core editor.
 *
 * @param props - Settings for this panel's Page.
 * @param props.sideColumns - Mount the journal's cards in Page mode only.
 * @returns Page or edgeless surface, updated by the existing mode subscription hook.
 */
export function DemoEditorSurface({ sideColumns }: { sideColumns?: boolean }) {
  const { mode } = useEditorMode();
  if (mode === "edgeless") {
    return <RegisteredSurface mode="edgeless" />;
  }
  return <PageSurface sideColumns={sideColumns} />;
}
