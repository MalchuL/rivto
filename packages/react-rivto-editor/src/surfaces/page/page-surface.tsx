import { BlockEditor, BlockEditorEnd, type BlockVirtualizationOptions } from "@chulane/rivto-page";
import type { HTMLAttributes, ReactNode } from "react";
import { PageSideLayout, type PageSideLayoutOptions } from "./page-side-layout";
import { SurfaceBoundary } from "../surface";
import { useReactPanelContext } from "../../hooks/editor/use-react-panel-context";
import { ESTIMATED_ROOT_HEIGHT } from "./page-virtualization-context";
import { usePageVirtualization } from "../../hooks/editor/use-page-virtualization";
import { useEditorRoot, useRootBlockIds } from "../../hooks";

const PAGE_SURFACE_CLASS = "page-surface";

/** Host configuration for the current Page occurrence. */
export type PageSurfaceProps = {
  /** Optional per-Page column layout and borrowed persistence adapter. */
  readonly sideLayout?: PageSideLayoutOptions;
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
 * @param props - Host settings for this Page instance.
 * @param props.sideLayout - Optional column layout restricted to the configured Page root.
 * @returns The sole Page surface implementation inside the existing extension boundary.
 * @throws Propagates host-context, attachment and rendering failures.
 */
export function PageSurface({ sideLayout }: PageSurfaceProps = {}) {
  const panel = useReactPanelContext().reactPanel;
  const content = (
    <SurfaceBoundary type="block">
      <PageSurfaceContent
        className={PAGE_SURFACE_CLASS}
        role="main"
        aria-label="Document editor"
        data-rivto-page-editor-root
        pageEndSlot
      />
    </SurfaceBoundary>
  );
  if (!sideLayout || panel.blocks.includeRoot || panel.rootBlockId !== sideLayout.rootBlockId) {
    return content;
  }
  return <PageSideLayout options={sideLayout}>{content}</PageSideLayout>;
}

/** Native root attributes used by the document and embedded Page presentations. */
type PageSurfaceContentProps = Pick<
  HTMLAttributes<HTMLDivElement>,
  "className" | "role" | "aria-label"
> & {
  /** Marks the document Page for cross-journal caret navigation. */
  readonly "data-rivto-page-editor-root"?: true;
  /** Whether registered Page extensions receive the trailing-control slot. */
  readonly pageEndSlot?: true;
  /** Host controls rendered inside the registered drop surface while the root list is empty. */
  readonly emptyContent?: ReactNode;
};

/**
 * Attaches the panel-owned Page controller and its ending slot to one DOM root.
 *
 * Root IDs identify the empty state, final root, and whether the host's windowing
 * threshold is reached. Page independently observes the addressed model, so
 * unmounted selection stays in the panel. Native root attributes identify this occurrence
 * for cross-journal navigation and host event routing.
 *
 * @param props - Native root attributes and optional trailing Page controls.
 * @param props.className - Presentation-owned root class.
 * @param props.role - Accessible landmark role for this occurrence.
 * @param props.aria-label - Accessible name retained by the panel root.
 * @param props.data-rivto-page-editor-root - Optional cross-journal navigation marker.
 * @param props.pageEndSlot - Whether the occurrence exposes the Page ending slot.
 * @param props.emptyContent - Optional content for the panel's empty drop area.
 * @returns One registered editor landmark containing the Page forest and optional ending slot.
 * @throws Propagates controller lifecycle, model reads and renderer failures.
 */
export function PageSurfaceContent(props: PageSurfaceContentProps) {
  const { pageEndSlot, emptyContent, ...rootAttributes } = props;
  const rootIds = useRootBlockIds();
  const { reactPanel } = useReactPanelContext();
  const { rootBlockId } = reactPanel;
  const { ref } = useEditorRoot();
  const settings = usePageVirtualization();
  let virtualization: BlockVirtualizationOptions | undefined;
  if (
    settings.threshold === true ||
    (typeof settings.threshold === "number" && rootIds.length >= settings.threshold)
  ) {
    virtualization = { estimateSize: ESTIMATED_ROOT_HEIGHT, overscan: settings.overscan };
  }

  // A scoped Page can append siblings only when its boundary exists but is hidden.
  const showEndSlot =
    pageEndSlot &&
    (rootBlockId === undefined ||
      (!reactPanel.blocks.hasBlock(rootBlockId) &&
        reactPanel.document.blocks.hasBlock(rootBlockId)));

  /*
   * `ref` registers the same element as the EditorPanel DOM/event root.
   * Root attributes preserve the owning presentation's styling and landmark.
   * The document presentation's `data-rivto-page-editor-root` is
   * PAGE_EDITOR_ROOT_ATTRIBUTE in constants.ts; PAGE_EDITOR_ROOT_SELECTOR uses
   * it for cross-journal caret navigation.
   * `data-empty` exposes document emptiness to styles and integration tests.
   * `role` and `aria-label` preserve the accessible editor landmark.
   * The Page root's tabIndex permits structural focus without tab-order noise.
   */
  return (
    <BlockEditor
      {...rootAttributes}
      editor={reactPanel.page}
      emptyDropParentId={rootBlockId ?? null}
      ref={ref}
      virtualization={virtualization}
      data-rivto-surface="block"
      data-empty={rootIds.length ? undefined : "true"}
    >
      {rootIds.length === 0 && emptyContent}
      {/* PAGE_END_SLOT_ATTRIBUTE in constants.ts marks the TrailingBlock portal target.
       * Used to add "Add block" buttons at the end of the page.
       */}
      {showEndSlot && <PageEndSlot blockId={rootIds.at(-1)} />}
    </BlockEditor>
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
