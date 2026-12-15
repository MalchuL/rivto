/** Selects the demo surface and binds prepared Pages to the shared document adapter. */
import {
  RegisteredSurface,
  PageSurface,
  useEditorMode,
  useReactPanel,
  getSideBlockPage,
} from "@chulane/rivto-react";
import { getDemoSideStore } from "./editor-sides/side-block-store";
import { DEFAULT_DEMO_SIDE_BLOCK_CONNECTOR_MODE } from "./editor-sides/side-connector-mode";

/**
 * Provides document storage to prepared journals and to the playground for custom extensions.
 *
 * Ordinary unprepared journals have no layout. The playground deliberately allows
 * independent comments on the unscoped Page without creating hidden block roots.
 *
 * @returns Page configured for the current editor and its authored root, if available.
 * @throws Outside an editor panel.
 */
export function DemoPageSurface() {
  const { editor } = useReactPanel();
  const rootBlockId = getSideBlockPage(editor.getDocument())?.pageRootId;
  if (!rootBlockId && !new URLSearchParams(window.location.search).has("test_features")) {
    return <PageSurface />;
  }
  return (
    <PageSurface
      sideLayout={{
        rootBlockId,
        store: getDemoSideStore(editor),
        connectors: DEFAULT_DEMO_SIDE_BLOCK_CONNECTOR_MODE,
      }}
    />
  );
}

/**
 * Renders the presentation selected on this document's core editor.
 *
 * @returns Page or edgeless surface, updated by the existing mode subscription hook.
 */
export function DemoEditorSurface() {
  const { mode } = useEditorMode();
  if (mode === "edgeless") {
    return <RegisteredSurface mode="edgeless" />;
  }
  return <DemoPageSurface />;
}
