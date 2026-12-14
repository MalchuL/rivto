/** React host for the columns of one mounted Page occurrence. */
import {
  createContext,
  useCallback,
  useContext,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";
import type { EditorSideConnectorMode } from "./types";
import type { SideColumnItem, SideColumnOptions } from "./side-column";
import type { SideColumnSnapshot, SideLayoutController } from "./side-layout-controller";
import { ResizableSideContent, SideItemContext } from "./resize/resizable-side-content";
import { useEditorSideLayout } from "./layout/use-editor-side-layout";
import type { EditorSidePosition } from "./layout/types";

/** Host override for the connector mode inside the current React subtree. */
export const EditorSideConnectorModeContext = createContext<EditorSideConnectorMode | undefined>(
  undefined,
);

/** Inline preferences consumed by the responsive side-column width rules. */
interface EditorSideItemStyle extends CSSProperties {
  /** Host-supplied horizontal distance from the column's reference line. */
  readonly "--rivto-side-block-offset": string;
  /** Column width before individual preferences and viewport constraints are applied. */
  readonly "--rivto-side-block-width": string;
  /** Side-specific viewport space beyond the page-facing edge. */
  readonly "--rivto-side-block-max-width"?: string;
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
  const positions = useEditorSideLayout(boundary, root, columns, connectorMode);

  return (
    <div
      ref={setBoundary}
      className="rivto-side-layout"
      data-side-layout
      data-has-side-blocks={columns.some((column) => column.items.length > 0)}
    >
      <div className="rivto-side-layout-content">{children}</div>
      <div className="rivto-side-layout-layer">
        {columns.flatMap(({ items, options, setWidth }) =>
          items.map((item) => (
            <EditorSideItem
              key={item.id}
              item={item}
              options={options}
              setWidth={setWidth}
              position={positions[item.id]}
            />
          )),
        )}
      </div>
    </div>
  );
}

/** Inputs for one positioned column item, independent of its React content. */
type EditorSideItemProps = {
  readonly item: SideColumnItem;
  readonly options: Required<SideColumnOptions>;
  readonly position?: EditorSidePosition;
  readonly setWidth?: SideColumnSnapshot["setWidth"];
};

/**
 * Places one item outside the document surface and exposes its measured frame to resize controls.
 *
 * Stable layout IDs keep mounted nodes and their local state intact through insertions
 * and removals. Each frame stays mounted when its anchor temporarily leaves the virtual tree.
 *
 * @param props - Column item, policy and current measurement.
 * @param props.item - Stable layout identity and host-owned React node.
 * @param props.options - Column placement, spacing and default dimensions.
 * @param props.setWidth - Optional shared width commit for a column-resizable item.
 * @param props.position - Measured top and width constraints, absent for unmounted anchors.
 * @returns A positioned frame hidden until its anchor can be measured.
 */
function EditorSideItem({ item, options, position, setWidth }: EditorSideItemProps) {
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  return (
    <div
      ref={setElement}
      className="rivto-side-block"
      data-side-layout-item-id={item.id}
      data-side-block-id={item.stored ? item.id : undefined}
      data-side-column-id={options.id}
      data-side-resize={options.resize}
      data-side-block-placement={options.position}
      data-side-block-spacing={options.spacing}
      style={getEditorSideStyle(options, position)}
    >
      {position?.connector && (
        <svg className="rivto-side-block-connector" aria-hidden="true" data-side-block-connector>
          <path d={position.connector} />
        </svg>
      )}
      <SideItemContext.Provider value={{ element, placement: options.position, position }}>
        {setWidth ? (
          <ResizableSideContent onWidthChange={setWidth}>{item.content}</ResizableSideContent>
        ) : (
          item.content
        )}
      </SideItemContext.Provider>
    </div>
  );
}

/**
 * Translates column dimensions and measured geometry to item-local CSS.
 *
 * Percentage widths resolve against the Page boundary. Only outer columns are
 * limited by the distance from the pinned edge to the viewport. An individual
 * resize preference can override the default width without changing the column.
 *
 * @param options - Horizontal reference line, signed offset and default width.
 * @param position - Latest measurement, or undefined for an unmounted anchor.
 * @returns Inline layout properties, hiding the item until an anchor is measured.
 */
function getEditorSideStyle(
  options: Required<SideColumnOptions>,
  position: EditorSidePosition | undefined,
): EditorSideItemStyle {
  return {
    top: position?.top ?? 0,
    visibility: position ? "visible" : "hidden",
    "--rivto-side-block-offset": `${options.offset}px`,
    "--rivto-side-block-width":
      typeof options.width === "number" ? `${options.width}px` : options.width,
    "--rivto-side-block-max-width":
      position && options.position !== "center" ? `${position.maximumWidth}px` : undefined,
  };
}
