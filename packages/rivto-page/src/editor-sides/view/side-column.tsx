/** React column wrappers and positioned item frames inside the Page's side layer. */
import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  type CSSProperties,
  type HTMLAttributes,
} from "react";
import type { SideColumn as ColumnApi, SideColumnSnapshot } from "../columns/side-column";
import type { SideColumnLayout, SideLayoutElements, EditorSidePosition } from "../layout/types";
import type { SideColumnItem } from "../types";
import { sideColumnStyle } from "./side-column-style";

/** Operations borrowed from the layout instance returned by addColumn. */
export type SideColumn = ColumnApi;

/** Snapshot and live DOM registries passed from EditorSides to one column renderer. */
type ColumnView = {
  readonly column: SideColumnSnapshot;
  readonly elements: SideLayoutElements;
  readonly positions: Readonly<Record<string, EditorSidePosition>>;
};

/** Each provider binds the renderer to its own column in the current Page. */
export const ColumnContext = createContext<ColumnView | null>(null);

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
  const columnClass = "rivto-side-column";
  const columnStyle = style ?? (className ? undefined : sideColumnStyle("right"));
  return (
    <div
      {...props}
      ref={attach}
      data-side-column={id}
      style={columnStyle}
      className={className ? `${columnClass} ${className}` : columnClass}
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
      style={getFrameStyle(position)}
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
 * Positions a frame vertically once its anchor has been measured in this Page.
 *
 * The enclosing column owns horizontal geometry. Its percentage widths resolve
 * against the Page boundary. Only outer columns are
 * limited by the distance from the pinned edge to the viewport. The same
 * configured width applies to both temporary and stored items in a column.
 *
 * @param position - Latest measurement, or undefined for an unmounted anchor.
 * @returns Inline layout properties, hiding the item until an anchor is measured.
 */
function getFrameStyle(position: EditorSidePosition | undefined): CSSProperties {
  return {
    top: position?.top ?? 0,
    visibility: position ? "visible" : "hidden",
  };
}
