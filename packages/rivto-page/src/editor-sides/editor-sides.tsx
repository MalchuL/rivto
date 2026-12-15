/** React host for the columns of one mounted Page occurrence. */
import {
  createContext,
  useCallback,
  useContext,
  useState,
  useLayoutEffect,
  useMemo,
  useSyncExternalStore,
  type CSSProperties,
  type HTMLAttributes,
  type ReactNode,
} from "react";
import type { EditorSideConnectorMode } from "./types";
import type { SideColumnItem, SideColumn as ColumnApi } from "./side-column";
import type { SideColumnSnapshot, SideLayoutController } from "./side-layout-controller";

import { useEditorSideLayout } from "./layout/use-editor-side-layout";
import { sideColumnStyle } from "./side-column-style";
import type {
  SideColumnLayout,
  SideLayoutBounds,
  SideLayoutElements,
  EditorSidePosition,
} from "./layout/types";

/** Host override for the connector mode inside the current React subtree. */
export const EditorSideConnectorModeContext = createContext<EditorSideConnectorMode | undefined>(
  undefined,
);

const BoundsContext = createContext<SideLayoutBounds | null | undefined>(undefined);

/**
 * Reads the current Page editor and positioning container in viewport coordinates.
 *
 * The shared layout observer publishes both rectangles on scroll, resize and layout changes.
 *
 * @returns Both bounds in CSS pixels, or null until the editor is mounted.
 * @throws Outside the side column layer.
 */
export function useSideLayout(): SideLayoutBounds | null {
  const bounds = useContext(BoundsContext);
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
  const views = useMemo(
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
        <BoundsContext.Provider value={bounds}>{views}</BoundsContext.Provider>
      </div>
    </div>
  );
}

/** Operations borrowed from the layout instance returned by addColumn. */
export type SideColumn = ColumnApi;

type ColumnView = {
  readonly column: SideColumnSnapshot;
  readonly elements: SideLayoutElements;
  readonly positions: Readonly<Record<string, EditorSidePosition>>;
};

const ColumnContext = createContext<ColumnView | null>(null);

/**
 * Reads the current column's ordered items and registration.
 *
 * The layout owns the column. Its operations edit the live lists even when
 * called from an event handler that captured an earlier snapshot.
 *
 * @param id - Column identity supplied to this renderer.
 * @returns Current column snapshot and list operations scoped to its ID.
 * @throws Outside a column renderer or when the nearest column has a different ID.
 */
export function useSideColumn(id: string): {
  readonly column: Pick<SideColumnSnapshot, "options" | "items">;
  readonly operations: SideColumnSnapshot["operations"];
} {
  const view = useContext(ColumnContext);
  if (!view || view.column.options.id !== id) {
    throw new Error("useSideColumn requires the matching side column");
  }
  return { column: view.column, operations: view.column.operations };
}

/** Native wrapper attributes with vertical layout rules for the column's ordered groups. */
export type SideColumnViewProps = HTMLAttributes<HTMLDivElement> & Partial<SideColumnLayout>;

/**
 * Positions a column relative to the Page and registers its vertical rules while mounted.
 *
 * @param props - Native wrapper attributes and layout rules.
 * @param props.children - Custom content including SideColumnContent, which is the default.
 * @param props.className - Additional classes applied to the wrapper.
 * @param props.style - Horizontal geometry. Without a class or style the default is 280px against the right edge.
 * @param props.alignment - Anchor edge for the stack, centered on its row by default.
 * @param props.gap - Minimum gap in CSS pixels, defaulting to eight.
 * @param props.overlap - Collision policy, pushing later groups down by default.
 * @param props.spacing - Reserve vertical space by default, or flow over the Page.
 * @returns A positioning boundary for the items rendered inside this column.
 * @throws Outside a column renderer or for a negative or non-finite gap.
 */
export function SideColumn({
  children,
  className,
  style,
  alignment = "center",
  gap = 8,
  spacing = "reserve",
  overlap = "down",
  ...props
}: SideColumnViewProps) {
  const view = useContext(ColumnContext);
  if (!view) {
    throw new Error("SideColumn requires a column renderer");
  }
  if (!Number.isFinite(gap) || gap < 0) {
    throw new RangeError("Column gap must be finite and nonnegative");
  }
  const { column, elements } = view;
  const { id } = column.options;
  useLayoutEffect(() => {
    // Moving a column horizontally can change its connector without triggering ResizeObserver.
    elements.schedule?.();
  }, [elements, style, className]);
  const attach = useCallback(
    (element: HTMLDivElement | null) => {
      if (element) {
        elements.columns.set(id, { element, options: { alignment, gap, spacing, overlap } });
      } else {
        elements.columns.delete(id);
      }
      elements.schedule?.();
    },
    [elements, id, alignment, gap, spacing, overlap],
  );
  return (
    <div
      {...props}
      ref={attach}
      data-side-column={id}
      style={style ?? (className ? undefined : sideColumnStyle("right"))}
      className={className ? `rivto-side-column ${className}` : "rivto-side-column"}
    >
      {children ?? <SideColumnContent />}
    </div>
  );
}

/**
 * Mounts the ordered frames of the nearest column once inside the host markup.
 *
 * Keep SideColumn as the absolute positioning boundary when adding wrappers.
 *
 * @returns Positioned registered and temporary content in their shared order.
 * @throws Outside a column renderer.
 */
export function SideColumnContent() {
  const view = useContext(ColumnContext);
  if (!view) {
    throw new Error("SideColumnContent requires a side column");
  }
  const { column, elements, positions } = view;
  return column.items.map((item) => (
    <EditorSideItem
      key={item.id}
      item={item}
      columnId={column.options.id}
      frames={elements.frames}
      position={positions[item.id]}
    />
  ));
}

/** Inputs for one positioned column item, independent of its React content. */
type EditorSideItemProps = {
  readonly item: SideColumnItem;
  readonly columnId: string;
  readonly position?: EditorSidePosition;
  readonly frames: SideLayoutElements["frames"];
};

/**
 * Places one item outside the document surface and exposes its measured frame to the Page layout.
 *
 * Stable layout IDs keep mounted nodes and their local state intact through insertions
 * and removals. Each frame stays mounted when its anchor temporarily leaves the virtual tree.
 *
 * @param props - Column item, policy and current measurement.
 * @param props.item - Stable layout identity and host-owned React node.
 * @param props.columnId - Stable identity of the enclosing column.
 * @param props.frames - Occurrence-local registry updated on mount and unmount.
 * @param props.position - Measured top and physical edge, absent for unmounted anchors.
 * @returns A positioned frame hidden until its anchor can be measured.
 */
function EditorSideItem({ item, columnId, position, frames }: EditorSideItemProps) {
  const setElement = useCallback(
    (element: HTMLDivElement | null) => {
      if (element) {
        frames.set(item.id, element);
      } else {
        frames.delete(item.id);
      }
    },
    [frames, item.id],
  );
  return (
    <div
      ref={setElement}
      className="rivto-side-block"
      data-side-layout-item-id={item.id}
      data-side-block-id={item.stored ? item.id : undefined}
      data-side-column-id={columnId}
      data-side-block-placement={position?.placement}
      data-side-block-spacing={position?.spacing}
      style={getEditorSideStyle(position)}
    >
      {position?.connector && (
        <svg className="rivto-side-block-connector" aria-hidden="true" data-side-block-connector>
          <path d={position.connector} />
        </svg>
      )}
      {item.content}
    </div>
  );
}

/**
 * Translates column dimensions and measured geometry to item-local CSS.
 *
 * Percentage widths resolve against the Page boundary. Only outer columns are
 * limited by the distance from the pinned edge to the viewport. The same
 * configured width applies to both temporary and stored items in a column.
 *
 * @param position - Latest measurement, or undefined for an unmounted anchor.
 * @returns Inline layout properties, hiding the item until an anchor is measured.
 */
function getEditorSideStyle(position: EditorSidePosition | undefined): CSSProperties {
  return {
    top: position?.top ?? 0,
    visibility: position ? "visible" : "hidden",
  };
}
