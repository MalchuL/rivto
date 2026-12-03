import { useLayoutEffect, type ReactNode } from "react";
import { BlockDragExtension } from "@chulane/rivto-page";
import { useReactPanelContext } from "../../hooks/editor/use-react-panel-context";
import type { PageDragExtensionOptions } from "../../extensions/block-drag/types";
import { PageDragContext } from "./page-drag-context";
import { useEditorRoot } from "../../hooks/editor/use-editor-root";
import { PageBlockDrag } from "./page-block-drag";

/** Existing surface subtree borrowed by the optional Page drag installation. */
export interface PageDragBoundaryProps extends Omit<PageDragExtensionOptions, "children"> {
  readonly children?: ReactNode;
}

/**
 * Installs Page's pointer owner against the existing occurrence and panel commands.
 *
 * The effect owns the drag adapter attachment and extension registration. Removing
 * the host extension cancels its gesture, unregisters its receiving occurrence and
 * releases listeners; the panel continues to own its Page controller. Registration
 * options are immutable for this installation; changing one reinstalls the gesture.
 *
 * @param props - Existing surface content, without an additional DOM wrapper.
 * @param props.children - Subtree rendered by the surface boundary.
 * @param props.activationDistance - Pointer travel in CSS pixels before activation.
 * @param props.documentIdentity - Host-declared logical document shared by replicated
 * views; undefined compares document model objects only.
 * @param props.onExternalDrop - Host handler for releases outside every editor occurrence.
 * @returns The same subtree with optional pointer dragging installed after commit.
 */
export function PageDragBoundary({
  children,
  activationDistance = 4,
  documentIdentity,
  onExternalDrop,
}: PageDragBoundaryProps) {
  const { reactPanel } = useReactPanelContext();
  const { element } = useEditorRoot();
  useLayoutEffect(() => {
    if (!element) {
      return;
    }
    const drag = new PageBlockDrag(reactPanel, documentIdentity);
    const detach = drag.attach(element, reactPanel.page.dropTargets);
    try {
      const stop = reactPanel.page.extensions.register(
        "host.drag",
        new BlockDragExtension(drag, drag, activationDistance, onExternalDrop),
      );
      return () => {
        const errors: unknown[] = [];
        for (const release of [stop, detach]) {
          try {
            release();
          } catch (error) {
            errors.push(error);
          }
        }
        if (errors.length) {
          throw new AggregateError(errors, "Page drag cleanup failed");
        }
      };
    } catch (error) {
      try {
        detach();
      } catch (cleanupError) {
        throw new AggregateError([error, cleanupError], "Page drag setup failed during cleanup");
      }
      throw error;
    }
  }, [reactPanel, element, activationDistance, documentIdentity, onExternalDrop]);
  return <PageDragContext.Provider value={true}>{children}</PageDragContext.Provider>;
}
