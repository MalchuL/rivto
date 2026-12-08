import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  useSyncExternalStore,
  type ComponentType,
  type CSSProperties,
  type ReactNode,
} from "react";
import type { EditorSide, EditorSideRendererProps } from "./types";
import type { EditorSideRegistry } from "./registry";
import {
  assertEditorSideLayoutOptions,
  getEditorSideOffset,
  type EditorSideLayoutOptions,
  type EditorSideConnectorMode,
} from "./layout/geometry";
import { EditorSideWidthHandle } from "./resize/editor-side-width";
import { assertEditorSideWidth } from "./resize/editor-side-width-value";
import {
  useEditorSideLayout,
  type EditorSideLayout,
  type EditorSidePosition,
} from "./layout/use-editor-side-layout";

/** Host override for the connector mode inside the current React subtree. */
export const EditorSideConnectorModeContext = createContext<EditorSideConnectorMode | undefined>(
  undefined,
);

/** Inline preference consumed by the responsive side-column width rule. */
interface EditorSideItemStyle extends CSSProperties {
  /** Host-supplied horizontal distance for this item occurrence. */
  readonly "--rivto-side-block-offset"?: string;
  /** Preferred width before host and viewport constraints are applied. */
  readonly "--rivto-side-block-preferred-width"?: string;
  /** Side-specific viewport space beyond the page-facing edge. */
  readonly "--rivto-side-block-max-width"?: string;
}

/** Presentation and host callbacks borrowed by one mounted Page occurrence. */
export interface EditorSidesProps {
  /** Root element forwarded by this occurrence's BlockEditor, or null until attached. */
  readonly root: HTMLElement | null;
  /** Current host records in stable order. Only mounted block anchors participate in Page layout. */
  readonly sides: readonly EditorSide[];
  /** Shared type lookups and invalidation subscriptions, owned by the host. */
  readonly registry: Pick<EditorSideRegistry, "get" | "revision" | "subscribe">;
  /** Independent column policies, defaulting to centered downward layout. */
  readonly layout?: EditorSideLayoutOptions;
  /** Preferred column width from 120 to 960 CSS pixels. Omit to use the CSS preference. */
  readonly defaultWidth?: number;
  /** Existing Page subtree, rendered once. */
  readonly children?: ReactNode;
  /**
   * Delegates a renderer edit to the current host.
   *
   * @param id - Stable side identity.
   * @param data - Replacement renderer data.
   * @returns Whether the host updated the record.
   */
  readonly onUpdateData: (id: string, data: unknown) => boolean;
  /**
   * Commits a completed resize to the host.
   *
   * @param id - Stable side identity.
   * @param width - Preferred width in CSS pixels.
   * @returns Whether the host updated the record.
   */
  readonly onUpdateWidth: (id: string, width: number) => boolean;
  /**
   * Requests removal of the side from its host.
   *
   * @param id - Stable side identity.
   * @returns Whether the host removed the record.
   */
  readonly onRemove: (id: string) => boolean;
}

/**
 * Renders registered side components beside the mounted rows of one Page occurrence.
 *
 * Missing and virtualized anchors stay hidden until mounted. The view borrows the
 * registry and forwards renderer edits to the host, which owns persistence.
 *
 * @param props - Shared layout preferences and existing page surface.
 * @param props.root - Native root exposed by the current BlockEditor ref.
 * @param props.sides - Current side records in stable creation order.
 * @param props.onUpdateData - Receives a side ID and replacement renderer data.
 * @param props.onUpdateWidth - Receives a side ID and completed width adjustment.
 * @param props.onRemove - Receives the ID of the side to remove.
 * @param props.registry - Shared read-only access to renderer registrations.
 * @param props.layout - Optional positioning rules for each side column.
 * @param props.defaultWidth - Optional host-supplied side-column preference in CSS pixels.
 * @param props.children - Existing page surface and extensions.
 * @returns A surface and its independently interactive side-content layer.
 * @throws If the configured width is outside 120–960 CSS pixels or a column offset is nonfinite.
 */
export function EditorSides({
  root,
  sides,
  registry,
  layout: layoutOptions,
  defaultWidth,
  children,
  ...callbacks
}: EditorSidesProps) {
  if (defaultWidth !== undefined) {
    assertEditorSideWidth(defaultWidth, "Editor side defaultWidth");
  }
  assertEditorSideLayoutOptions(layoutOptions);
  const connectorMode = useContext(EditorSideConnectorModeContext);
  const layout = useMemo(
    () =>
      connectorMode === undefined ? layoutOptions : { ...layoutOptions, connectors: connectorMode },
    [connectorMode, layoutOptions],
  );
  const { registeredSides, sideLayout } = useRegisteredSides(sides, registry);
  const [boundary, setBoundary] = useState<HTMLDivElement | null>(null);
  const positions = useEditorSideLayout(boundary, root, sideLayout, layout);

  return (
    <div
      ref={setBoundary}
      className="rivto-side-layout"
      data-side-layout
      data-has-side-blocks={registeredSides.length > 0}
    >
      <div className="rivto-side-layout-content">{children}</div>
      <div className="rivto-side-layout-layer">
        {registeredSides.map(({ side, registration }) => (
          <EditorSideItem
            key={side.id}
            side={side}
            position={positions[side.id]}
            component={registration.render}
            {...callbacks}
            defaultWidth={defaultWidth}
            offset={getEditorSideOffset(side.placement, registration.layout?.offset, layout)}
          />
        ))}
      </div>
    </div>
  );
}

/**
 * Subscribes to registrations and separates renderer data from layout inputs.
 *
 * The layout snapshot keeps its identity across content-only edits so active
 * row reservations and observers survive until geometry or membership changes.
 *
 * @param sides - Current records supplied by the host.
 * @param registry - Borrowed lookups and notifications for side renderer types.
 * @returns Registered block-anchored sides and their current layout descriptors.
 */
function useRegisteredSides(sides: readonly EditorSide[], registry: EditorSidesProps["registry"]) {
  const revision = useSyncExternalStore(
    (listener) => registry.subscribe(listener),
    () => registry.revision,
    () => registry.revision,
  );
  const registeredSides = useMemo(
    () =>
      sides.flatMap((side) => {
        if (side.anchorType !== "block") {
          return [];
        }
        const registration = registry.get(side.type);
        return registration ? [{ side, registration }] : [];
      }),
    [registry, revision, sides],
  );
  // Content edits must not tear down row reservations when geometry is unchanged.
  const layoutSnapshot = JSON.stringify(
    registeredSides.map(({ side: { id, anchorId, spacing, placement }, registration }) => ({
      id,
      anchorId,
      spacing,
      placement,
      alignment: registration.layout?.alignment,
      layers: registration.layout?.layers,
      offset: registration.layout?.offset,
    })),
  );
  const sideLayout = useMemo(
    () => JSON.parse(layoutSnapshot) as EditorSideLayout[],
    [layoutSnapshot],
  );
  return { registeredSides, sideLayout };
}

/** Inputs for one positioned lightweight side component. */
interface EditorSideItemProps extends Pick<
  EditorSidesProps,
  "onUpdateData" | "onUpdateWidth" | "onRemove"
> {
  /** Current detached record. */
  readonly side: EditorSide;
  /** Measured position, absent when the anchor is not mounted. */
  readonly position?: EditorSidePosition;
  /** Host-registered renderer for the record type. */
  readonly component: ComponentType<EditorSideRendererProps>;
  /** Host-supplied preference used when this record has no override. */
  readonly defaultWidth?: number;
  /** Host-supplied distance from the editor edge for this item's side. */
  readonly offset?: number;
}

/**
 * Places one renderer outside the document surface and binds its mutations.
 *
 * @param props - Record, renderer, position, and borrowed document operations.
 * @param props.side - Current detached editor side record.
 * @param props.position - Measured top, or undefined for an unmounted anchor.
 * @param props.component - Renderer registered for this record's type.
 * @param props.onUpdateData - Host callback for renderer data replacements.
 * @param props.onUpdateWidth - Host callback for completed resize operations.
 * @param props.onRemove - Host callback for removal of this side.
 * @param props.defaultWidth - Host preference used until this record is resized.
 * @param props.offset - Optional signed distance from the editor edge in CSS pixels.
 * @returns A positioned renderer hidden until its anchor can be measured.
 */
function EditorSideItem(props: EditorSideItemProps) {
  const { side, position, component: Component, onUpdateData, onUpdateWidth, onRemove } = props;
  const [item, setItem] = useState<HTMLDivElement | null>(null);
  const updateWidth = useCallback(
    (width: number) => {
      onUpdateWidth(side.id, width);
    },
    [onUpdateWidth, side.id],
  );
  return (
    <div
      ref={setItem}
      className="rivto-side-block"
      data-side-block-id={side.id}
      data-side-block-placement={side.placement}
      data-side-block-spacing={side.spacing}
      style={getEditorSideStyle(props)}
    >
      {position?.connector && (
        <svg className="rivto-side-block-connector" aria-hidden="true" data-side-block-connector>
          <path d={position.connector} />
        </svg>
      )}
      <Component
        side={side}
        update={(data) => onUpdateData(side.id, data)}
        remove={() => onRemove(side.id)}
      />
      {side.placement !== "full" && item && position && (
        <EditorSideWidthHandle
          item={item}
          placement={side.placement}
          width={position.width}
          maximumWidth={position.maximumWidth}
          updateWidth={updateWidth}
        />
      )}
    </div>
  );
}

/**
 * Translates the current geometry and optional width preference to side-local CSS.
 *
 * Full-width items fill the boundary. When width is omitted, the host stylesheet
 * supplies the responsive default without persisting it in the side record.
 *
 * @param props - Geometry and preferences for this occurrence.
 * @param props.side - Side providing the placement and optional preferred width.
 * @param props.position - Latest measurement, or undefined for an unmounted anchor.
 * @param props.defaultWidth - Host's preferred width for records without one.
 * @param props.offset - Signed distance in CSS pixels from the editor edge.
 * @returns Inline layout properties, hiding the item until an anchor is measured.
 */
function getEditorSideStyle({
  side,
  position,
  defaultWidth,
  offset,
}: Pick<
  EditorSideItemProps,
  "side" | "position" | "defaultWidth" | "offset"
>): EditorSideItemStyle {
  const preferredWidth = side.width ?? defaultWidth;
  return {
    top: position?.top ?? 0,
    visibility: position ? "visible" : "hidden",
    ...(offset === undefined ? {} : { "--rivto-side-block-offset": `${offset}px` }),
    ...(preferredWidth === undefined || side.placement === "full"
      ? {}
      : {
          "--rivto-side-block-preferred-width": `${preferredWidth}px`,
          ...(position ? { "--rivto-side-block-max-width": `${position.maximumWidth}px` } : {}),
        }),
  };
}
