/** Page rendering and optional side columns for one panel's existing editor root. */
import {
  BlockEditor,
  BlockEditorEnd,
  EditorSides,
  type BlockVirtualizationOptions,
  type SideColumnBridge,
} from "@chulane/rivto-page";
import { SurfaceBoundary } from "../surface";
import { useReactPanelContext } from "../../hooks/editor/use-react-panel-context";
import { ESTIMATED_ROOT_HEIGHT } from "./page-virtualization-context";
import { usePageVirtualization } from "../../hooks/editor/use-page-virtualization";
import { useEditorRoot, useRootBlockIds } from "../../hooks";

const PAGE_SURFACE_CLASS = "page-surface";

/** Presentation settings local to this Page, including when nested in another editor. */
export type PageSurfaceProps = {
  /**
   * Renders the panel's side columns. Pass true for block-anchored placement or
   * a bridge to supply both column and item components. Defaults to false.
   */
  readonly sideColumns?: boolean | SideColumnBridge;
};

/**
 * Renders the collaborative document as a nested writing page.
 *
 * The host supplies concrete content, container layouts and panel operations.
 * Page owns structural rendering, addressed descendants and optional root
 * windowing. The existing panel owns the controller outside React render;
 * this view borrows its attachment and never creates a second document tree.
 * Page-end insertion is available only for complete-document views or a hidden
 * subtree root whose insertion commands remain bounded to that root's children.
 *
 * Enabling side columns adds a layout container around the existing editor.
 * Changing between enabled and disabled remounts the editor subtree and can
 * reset focus and local drafts. To edit columns while keeping the same editor
 * mounted, leave the setting enabled and use `useReactPanel().sideColumns`.
 * Switching surfaces releases the layout while the panel retains its items.
 *
 * @param props - Settings for this Page instance.
 * @param props.sideColumns - Omit or pass false to keep the editor as the sole root.
 * Pass true to position side items beside their blocks, or supply a custom bridge.
 * @returns The sole Page surface implementation inside the existing extension boundary.
 * @throws Propagates host-context, attachment and rendering failures.
 */
export function PageSurface(props: PageSurfaceProps = {}) {
  return (
    <SurfaceBoundary type="block">
      <PageSurfaceContent {...props} />
    </SurfaceBoundary>
  );
}

/**
 * Attaches the panel-owned Page controller and its ending slot to one DOM root.
 *
 * Root IDs determine whether the host's windowing threshold is reached, whether
 * the Page is empty and which root precedes the ending slot. Page independently
 * observes the addressed model, so unmounted selection stays in the panel.
 * Native root attributes continue to identify this exact occurrence for
 * cross-journal navigation and host event routing.
 *
 * `ref` registers the same element as the EditorPanel DOM/event root.
 * `className` retains the public `.page-surface` styling hook.
 * `data-rivto-page-editor-root` is PAGE_EDITOR_ROOT_ATTRIBUTE in constants.ts.
 * PAGE_EDITOR_ROOT_SELECTOR uses it for cross-journal caret navigation.
 * `data-empty` exposes document emptiness to styles and integration tests.
 * `role` and `aria-label` preserve the accessible editor landmark.
 * The Page root's tabIndex permits structural focus without tab-order noise.
 *
 * @param props - Presentation settings from the surrounding PageSurface.
 * @param props.sideColumns - Enables the editor's sibling columns with the
 * default or supplied bridge. Omission avoids subscribing to side items.
 * @returns One registered editor landmark containing the Page forest and ending slot.
 * @throws Propagates controller lifecycle, model reads and renderer failures.
 */
function PageSurfaceContent({ sideColumns }: PageSurfaceProps) {
  const rootIds = useRootBlockIds();
  const { reactPanel, enabled } = useReactPanelContext();
  const { rootBlockId } = reactPanel;
  const { element, ref } = useEditorRoot();
  const settings = usePageVirtualization();
  let virtualization: BlockVirtualizationOptions | undefined;
  if (
    settings.threshold === true ||
    (typeof settings.threshold === "number" && rootIds.length >= settings.threshold)
  ) {
    virtualization = { estimateSize: ESTIMATED_ROOT_HEIGHT, overscan: settings.overscan };
  }

  const editor = (
    <BlockEditor
      editor={reactPanel.page}
      emptyDropParentId={rootBlockId ?? null}
      ref={ref}
      virtualization={virtualization}
      className={PAGE_SURFACE_CLASS}
      role="main"
      data-rivto-surface="block"
      data-rivto-page-editor-root
      data-empty={rootIds.length ? undefined : "true"}
      aria-label="Document editor"
    >
      {(rootBlockId === undefined ||
        (!reactPanel.blocks.hasBlock(rootBlockId) &&
          reactPanel.document.blocks.hasBlock(rootBlockId))) && (
        <PageEndSlot blockId={rootIds.at(-1)} />
      )}
    </BlockEditor>
  );
  if (!sideColumns) {
    return editor;
  }
  return (
    <EditorSides
      controller={reactPanel.sideColumns}
      bridge={sideColumns === true ? undefined : sideColumns}
      editorSurface={element}
      blockRegions={reactPanel.page.regions}
      inert={enabled === false}
    >
      {editor}
    </EditorSides>
  );
}

/** Canonical final root for the existing host trailing-control slot. */
interface PageEndSlotProps {
  readonly blockId: string | undefined;
}

/**
 * Makes the existing trailing-control slot accept end insertion without a spacer.
 *
 * Empty views keep their root-owned empty destination. Populated views bind the
 * actual final root's canonical boundary to the same slot used by trailing controls.
 * PAGE_END_SLOT_ATTRIBUTE in constants.ts marks the TrailingBlock portal target.
 * TrailingBlock uses that target to add "Add block" buttons at the end of the page.
 *
 * @param props - Last displayed root in this panel's scope.
 * @param props.blockId - Last root, or undefined for an empty view.
 * @returns One unchanged page-end slot with optional declarative drop registration.
 */
function PageEndSlot({ blockId }: PageEndSlotProps) {
  return (
    <BlockEditorEnd blockId={blockId}>
      <div data-page-end-slot="true" />
    </BlockEditorEnd>
  );
}
