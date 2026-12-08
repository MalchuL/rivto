/** Connects document-owned editor sides to the Page occurrence selected by the host. */
import {
  EditorSides,
  assertEditorSideLayoutOptions,
  assertEditorSideWidth,
  type EditorSideLayoutOptions,
  type EditorSidesProps,
  type EditorSideRegistry,
} from "@chulane/rivto-page";
import { useCallback, type ReactNode } from "react";
import { PAGE_EDITOR_ROOT_ATTRIBUTE } from "../../constants";
import { useEditorRoot, useReactPanel } from "../../hooks";
import type { ReactEditorExtension } from "../../managers";
import {
  deleteEditorSide,
  updateEditorSideData,
  updateEditorSideWidth,
  type PageRootReader,
} from "./store/editor-sides-store";
import { useEditorSides } from "./store/use-editor-sides";

/** Presentation settings shared by registered editor sides on Page surfaces. */
export interface EditorSidesExtensionOptions {
  /** Registry borrowed from the host extensions that register side components. */
  readonly registry: Pick<EditorSideRegistry, "get" | "revision" | "subscribe">;
  /** Presentation-only positioning rules; both columns default to centered downward layout. */
  readonly layout?: EditorSideLayoutOptions;
  /** Default preferred side-column width in CSS pixels; host CSS remains authoritative when omitted. */
  readonly defaultWidth?: number;
  /**
   * Selects the Page occurrence displaying the children of a prepared document root.
   *
   * @param document - Metadata and block hierarchy reads from the document shared by the mounted occurrences.
   * @returns Hidden Page root ID, or undefined to display sides on the ordinary top-level Page.
   */
  readonly getPageRootId?: (document: PageRootReader) => string | undefined;
}

/**
 * Installs a shared side-content layout for Page editor views.
 *
 * The extension owns the surface wrapper. Registered components are selected by persisted
 * type. Without a root selector, only the ordinary top-level Page displays editor sides.
 * A selector can choose a prepared, scoped Page. Embedded views and other surfaces
 * do not subscribe to the document's editor sides.
 *
 * @param options - Host registry, presentation settings and optional Page root selector.
 * @returns Extension registering the editor-view layout until removal or editor destruction.
 * @throws If defaultWidth is outside 120 through 960 CSS pixels or a configured
 * side offset is not a finite number.
 */
export function editorSidesExtension(options: EditorSidesExtensionOptions): ReactEditorExtension {
  if (options.defaultWidth !== undefined) {
    assertEditorSideWidth(options.defaultWidth, "Editor side defaultWidth");
  }
  assertEditorSideLayoutOptions(options.layout);

  /**
   * Places the registered Page surface inside its side-content boundary.
   *
   * @param props - Existing surface and other extension content.
   * @param props.children - The wrapped surface subtree.
   * @returns The selected Page with its sides, or the children alone for other occurrences.
   */
  function EditorSidesBoundary({ children }: { readonly children?: ReactNode }) {
    const panel = useReactPanel();
    const { element: root } = useEditorRoot();
    if (root && !root.hasAttribute(PAGE_EDITOR_ROOT_ATTRIBUTE)) {
      return children;
    }
    const pageRootId = options.getPageRootId?.(panel.getDocument());
    // An embedding includes the selected root itself; a Page panel displays its children.
    if (pageRootId !== panel.rootBlockId || panel.blocks.includeRoot) {
      return children;
    }
    return (
      <DocumentEditorSides
        root={root}
        registry={options.registry}
        layout={options.layout}
        defaultWidth={options.defaultWidth}
      >
        {children}
      </DocumentEditorSides>
    );
  }

  return {
    id: "editor.sides",
    setup: ({ surfaces }) => {
      surfaces.registerEditorWrapper(EditorSidesBoundary, "block");
    },
  };
}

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
function DocumentEditorSides({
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
