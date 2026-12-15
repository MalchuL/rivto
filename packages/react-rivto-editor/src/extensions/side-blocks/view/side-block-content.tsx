/** Composes ordinary Page rendering with a card around each side root. */
import type { BlockWrapperProps } from "@chulane/rivto-page";
import { useLayoutEffect, type ReactNode } from "react";
import { useRootBlockIds } from "../../../hooks";
import { useReactPanelContext } from "../../../hooks/editor/use-react-panel-context";
import { PageSurfaceContent } from "../../../surfaces/page/page-surface";
import { SideBlockCard } from "./side-block-card";

/** Presentation shown inside the side panel while its scoped root has no children. */
type SideBlockContentProps = { readonly emptyContent?: ReactNode };

/**
 * Renders the side collection using the panel's registered Page layouts.
 *
 * The panel owns the Page controller. This component borrows its attachment and
 * installs a card wrapper for this view until it unmounts.
 *
 * @param props - Optional presentation for an empty side collection.
 * @param props.emptyContent - Content shown inside the Page drop surface until its first root is inserted.
 * @returns The side block forest with the same registered layouts as the page.
 * @throws If rendered outside a parent editor panel.
 */
export function SideBlockContent({ emptyContent }: SideBlockContentProps) {
  const { reactPanel: panel } = useReactPanelContext();
  useLayoutEffect(
    () => panel.page.wrappers.register({ component: SideBlockPageCard, priority: 100 }),
    [panel],
  );
  return <PageSurfaceContent className="rivto-side-block-content" emptyContent={emptyContent} />;
}

/**
 * Wraps each side root in a card while leaving nested Page layouts intact.
 *
 * @param props - Page node and its existing composed subtree.
 * @param props.block - Node determining whether this occurrence is a side root.
 * @param props.children - Existing Page-owned block shell and descendants.
 * @returns A root card or the unchanged nested subtree.
 */
function SideBlockPageCard({ block, children }: BlockWrapperProps) {
  const roots = useRootBlockIds();
  if (!roots.includes(block.id)) {
    return children;
  }
  return (
    <SideBlockCard blockId={block.id} className="rivto-side-block-card" data-block-id={undefined}>
      {children}
    </SideBlockCard>
  );
}
