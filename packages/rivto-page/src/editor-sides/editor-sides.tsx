/** React host for the columns of one mounted Page occurrence. */
import {
  createContext,
  useCallback,
  useContext,
  useState,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type { SideLayoutBounds, SideLayoutElements } from "./layout/types";
import { useEditorSideLayout } from "./layout/use-editor-side-layout";
import type { SideLayoutController } from "./side-layout-controller";
import type { EditorSideConnectorMode } from "./types";
import { ColumnContext, SideColumn } from "./view/side-column";

/** Host override for the connector mode inside the current React subtree. */
export const EditorSideConnectorModeContext = createContext<EditorSideConnectorMode | undefined>(
  undefined,
);

const SideLayoutBoundsContext = createContext<SideLayoutBounds | null | undefined>(undefined);

/**
 * Reads the current Page editor and positioning container in viewport coordinates.
 *
 * The shared layout observer publishes both rectangles on scroll, resize and layout changes.
 *
 * @returns Both bounds in CSS pixels, or null until the editor is mounted.
 * @throws Outside the side column layer.
 */
export function useSideLayout(): SideLayoutBounds | null {
  const bounds = useContext(SideLayoutBoundsContext);
  if (bounds === undefined) {
    throw new Error("useSideLayout requires a side layout");
  }
  return bounds;
}

/** Presentation and live column snapshots borrowed by one Page occurrence. */
export type EditorSidesProps = {
  /** Root element forwarded by this occurrence's BlockEditor, or null until attached. */
  readonly root: HTMLElement | null;
  /** Page-owned snapshot source. Rendering does not own registration or destruction. */
  readonly controller: Pick<SideLayoutController, "snapshot" | "subscribe">;
  /** Which cards to connect to each anchor row, defaulting to the first card. */
  readonly connectors?: EditorSideConnectorMode;
  /** Existing Page subtree, rendered once. */
  readonly children?: ReactNode;
};

/**
 * Renders arbitrary column content relative to the mounted blocks of one Page occurrence.
 *
 * Missing and virtualized anchors stay hidden until mounted. The view borrows the
 * controller and subscribes to column membership changes. Each React node owns its
 * own data and edits, so a change to content does not tear down block reservations
 * and observers when membership and geometry are unchanged.
 *
 * @param props - Shared layout preferences and existing page surface.
 * @param props.root - Native root exposed by the current BlockEditor ref.
 * @param props.controller - Live columns configured for this Page by the host.
 * @param props.connectors - Connector policy used unless overridden by the nearest provider.
 * @param props.children - Existing page surface and extensions.
 * @returns A surface and its independently interactive side-content layer.
 * @throws If the controller has already been destroyed when React subscribes.
 */
export function EditorSides({ root, controller, connectors, children }: EditorSidesProps) {
  const subscribe = useCallback(
    (listener: () => void) => controller.subscribe(listener),
    [controller],
  );
  const read = useCallback(() => controller.snapshot, [controller]);
  const columns = useSyncExternalStore(subscribe, read, read);
  const connectorMode = useContext(EditorSideConnectorModeContext) ?? connectors;
  const [boundary, setBoundary] = useState<HTMLDivElement | null>(null);
  const [elements] = useState<SideLayoutElements>(() => ({
    frames: new Map(),
    columns: new Map(),
  }));
  const { positions, bounds } = useEditorSideLayout(
    boundary,
    root,
    columns,
    elements,
    connectorMode,
  );
  // Scrolling can change viewport coordinates without moving any card relative to its anchor.
  const columnViews = useMemo(
    () =>
      columns.map((column) => {
        const { id, render: Renderer } = column.options;
        return (
          <ColumnContext.Provider key={id} value={{ column, elements, positions }}>
            {Renderer ? <Renderer id={id} /> : <SideColumn />}
          </ColumnContext.Provider>
        );
      }),
    [columns, elements, positions],
  );

  return (
    <div
      ref={setBoundary}
      className="rivto-side-layout"
      data-side-layout
      data-has-side-blocks={columns.some((column) => column.items.length > 0)}
    >
      <div className="rivto-side-layout-content">{children}</div>
      <div className="rivto-side-layout-layer">
        <SideLayoutBoundsContext.Provider value={bounds}>
          {columnViews}
        </SideLayoutBoundsContext.Provider>
      </div>
    </div>
  );
}
