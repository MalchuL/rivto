/** Owns the Page occurrence's controller while the host and its extensions borrow columns. */
import {
  EditorSides,
  SideLayoutController,
  type EditorSideConnectorMode,
  type SideLayoutControllerOptions,
} from "@chulane/rivto-page";
import { useLayoutEffect, useMemo, useState, type PropsWithChildren } from "react";
import { useEditorRoot } from "../../hooks";
import { useReactPanelContext } from "../../hooks/editor/use-react-panel-context";

/** Options for a Page with local columns and optional shared nodes. */
export interface PageSideLayoutOptions extends SideLayoutControllerOptions {
  /** Hidden authored root whose children this Page displays. Omit for an ordinary root Page. */
  readonly rootBlockId?: string;
  /** Optional connector policy for each side column, defaulting to the first card. */
  readonly connectors?: EditorSideConnectorMode;
}

/** Layout configuration and extension subtree owned by one mounted Page. */
type PageSideLayoutProps = PropsWithChildren<{ readonly options: PageSideLayoutOptions }>;

/**
 * Creates one independent layout before mounting this Page's surface extensions.
 *
 * The surface owns the controller and publishes its columns on the invoking panel.
 * StrictMode cleanup permanently releases the preceding instance. Embeddings and
 * nested editors use their own panel and never borrow this panel's anchors.
 * The host retains its document adapter across surface changes and temporary unmounts.
 *
 * @param props - Current Page occurrence and presentation settings.
 * @param props.options - Borrowed storage, generator and connector policy for this view.
 * @param props.children - Existing Page surface and extensions.
 * @returns The Page inside its layout boundary, or null until the controller for this configuration is available.
 * @throws If called outside a panel or if controller setup or cleanup fails.
 */
export function PageSideLayout({ options, children }: PageSideLayoutProps) {
  const { reactPanel } = useReactPanelContext();
  const { element } = useEditorRoot();
  const { store, generateId, connectors } = options;
  const config = useMemo(
    () => ({ store, generateId, reactPanel }),
    [reactPanel, store, generateId],
  );
  const [mounted, setMounted] = useState<{
    readonly config: typeof config;
    readonly controller: SideLayoutController;
  }>();
  useLayoutEffect(() => {
    const current = new SideLayoutController(config);
    reactPanel.sideLayout = current;
    setMounted({ config, controller: current });
    return () => {
      reactPanel.sideLayout = undefined;
      current.destroy();
    };
  }, [reactPanel, config]);
  if (mounted?.config !== config) {
    return null;
  }
  return (
    <EditorSides controller={mounted.controller} root={element} connectors={connectors}>
      {children}
    </EditorSides>
  );
}
