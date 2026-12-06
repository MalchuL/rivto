import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentType,
  type CSSProperties,
  type ReactNode,
} from "react";
import { BLOCK_EDITOR_CLASSES } from "@chulane/rivto-page";
import { useEditorRoot, useReactPanel } from "../../hooks";
import type { ReactEditorExtension } from "../../managers";
import type { SideBlockRendererProps } from "./types";
import { SideLayoutRegistry } from "./registry";
import { isInPanel, PanelDOM } from "../../panels/panel-dom";
import {
  deleteSideBlock,
  updateSideBlockData,
  updateSideBlockWidth,
  type SideBlock,
  type SideBlockStorage,
} from "../side-blocks/side-blocks-store";
import {
  assertSideLayoutOptions,
  getSideBlockConnectorPath,
  getSideBlockOffset,
  getSideBlockTops,
  type SideLayoutColumnOptions,
  type SideLayoutConnectorMode,
  type SideLayoutOptions,
} from "./geometry";
import {
  captureInlineStyle,
  restoreInlineStyle,
  setGeneratedCssPixels,
  type TrackedInlineStyle,
} from "./side-block-inline-style";
import { useSideBlocks } from "../side-blocks/use-side-blocks";
import {
  getSideBlockPage,
  SIDE_BLOCK_PAGE_TYPE,
  SIDE_BLOCK_STORAGE_TYPE,
} from "../side-blocks/side-block-page";
import { SideBlockWidthHandle } from "../side-blocks/side-block-width";
import {
  assertSideBlockWidth,
  MAX_SIDE_BLOCK_WIDTH,
  MIN_SIDE_BLOCK_WIDTH,
} from "../side-blocks/side-block-width-value";

export { SideLayoutRegistry } from "./registry";
export type { SideBlockRendererProps, SideBlockRegistration } from "./types";

export type {
  SideLayoutColumnOptions,
  SideLayoutConnectorMode,
  SideLayoutOptions,
} from "./geometry";

/** Host override for the connector mode inside the current React subtree. */
export const SideLayoutConnectorModeContext = createContext<SideLayoutConnectorMode | undefined>(
  undefined,
);

/**
 * Leaves extension-owned topology containers contentless when rendered directly.
 *
 * Their ordinary block children remain owned by the shared Page layout.
 *
 * @returns No custom content for the hidden structural container.
 */
function SideBlockTopologyContainer() {
  return null;
}

/** Shared presentation settings for the side-block extension. */
export interface SideLayoutExtensionOptions {
  /** Registry shared with the host extensions that register cards. Defaults to an empty registry. */
  readonly registry?: Pick<SideLayoutRegistry, "get" | "revision" | "subscribe">;
  /** Presentation-only positioning rules; both columns default to centered downward layout. */
  readonly layout?: SideLayoutOptions;
  /** Default preferred side-column width in CSS pixels; host CSS remains authoritative when omitted. */
  readonly defaultWidth?: number;
}

/** Inline preference consumed by the responsive side-column width rule. */
interface SideBlockItemStyle extends CSSProperties {
  /** Extension-owned horizontal distance for this item occurrence. */
  readonly "--rivto-side-block-offset"?: string;
  /** Preferred width before host and viewport constraints are applied. */
  readonly "--rivto-side-block-preferred-width"?: string;
  /** Side-specific viewport space beyond the page-facing edge. */
  readonly "--rivto-side-block-max-width"?: string;
}

/** Absolute position of a mounted side block in its editor occurrence. */
interface SideBlockPosition {
  /** Top offset from the editor boundary in CSS pixels. */
  readonly top: number;
  /** Connector path in coordinates relative to the side item, when a handle is mounted. */
  readonly connector?: string;
  /** Current rendered item width in local CSS pixels. */
  readonly width: number;
  /** Available viewport width beyond the item's pinned page-facing edge. */
  readonly maximumWidth: number;
}

/** Fields that affect the placement of one side-block component. */
type SideBlockLayout = Pick<SideBlock, "id" | "anchorId" | "spacing" | "placement"> & {
  /** Host alignment for this renderer type, or undefined to use the column default. */
  readonly alignment?: SideLayoutColumnOptions["alignment"];
  /** Host collision layers, or undefined for the shared default layer. */
  readonly layers?: readonly string[];
  /** Type-specific horizontal offset tracked because it changes connector geometry. */
  readonly offset?: number;
};

/** Measured geometry for one visible side-block layout descriptor. */
interface SideBlockMeasurement extends SideBlockLayout {
  /** Anchor's own row, excluding its descendants. */
  readonly row: HTMLElement;
  /** Side component whose height is measured. */
  readonly item: HTMLElement;
  /** Anchor row's top relative to the boundary, in CSS pixels. */
  readonly top: number;
  /** Anchor row's bottom relative to the boundary, in CSS pixels. */
  readonly bottom: number;
  /** Side component's height in CSS pixels. */
  readonly height: number;
  /** Anchor row bounds from the current layout pass. */
  readonly rowBounds: DOMRect;
  /** Side component bounds from the current layout pass. */
  readonly itemBounds: DOMRect;
  /** Cards whose size can affect the selected connector mode. */
  readonly connectorCards: readonly HTMLElement[];
}

/** Original inline margin retained while the side layout owns extra space. */
interface OriginalMargin extends TrackedInlineStyle {
  /** Computed margin before the layout added reserved space, in CSS pixels. */
  readonly computed: number;
}

/** Original row margins indexed by the edge where side cards reserve space. */
type SideBlockMargins = Record<"margin-top" | "margin-bottom", Map<HTMLElement, OriginalMargin>>;

/**
 * Installs a shared side-content layout for page editor views.
 *
 * Components are selected by persisted type, and the extension registration owns
 * the surface wrapper. Layout options affect presentation only and default to
 * centered, downward-stacked columns. Embedded views do not read or render
 * side-block data.
 *
 * @param options - Optional presentation settings shared by registered cards.
 * @returns Extension registering the editor-view layout.
 * @throws If defaultWidth is outside 120 through 960 CSS pixels or a configured
 * side offset is not a finite number.
 */
export function sideLayoutExtension(
  options: SideLayoutExtensionOptions = {},
): ReactEditorExtension {
  if (options.defaultWidth !== undefined) {
    assertSideBlockWidth(options.defaultWidth, "Side-block defaultWidth");
  }
  assertSideLayoutOptions(options.layout);
  const registry = options.registry ?? new SideLayoutRegistry();
  /**
   * Places the registered editor surface inside its side-content boundary.
   *
   * @param props - Surface and other extension content to retain unchanged.
   * @param props.children - The wrapped surface subtree.
   * @returns The surface and its side blocks, or only the surface in an embedding.
   */
  function SideLayoutBoundary({ children }: { readonly children?: ReactNode }) {
    const panel = useReactPanel();
    const topology = getSideBlockPage(panel.editor.getDocument());
    const displaysPreparedPage = topology?.pageRootId === panel.rootBlockId;
    // Unprepared documents retain the original top-level layout. Prepared
    // documents render side content only around their explicitly scoped page.
    if (topology ? !displaysPreparedPage : panel.rootBlockId !== undefined) {
      return children;
    }
    return (
      <SideLayoutView
        registry={registry}
        layout={options.layout}
        defaultWidth={options.defaultWidth}
      >
        {children}
      </SideLayoutView>
    );
  }

  return {
    id: "editor.side-layout",
    setup: (editor) => {
      const releasePage = editor.blockTypes.register({
        definition: { type: SIDE_BLOCK_PAGE_TYPE, title: "Side-block page" },
        render: SideBlockTopologyContainer,
      });
      const releaseStorage = editor.blockTypes.register({
        definition: { type: SIDE_BLOCK_STORAGE_TYPE, title: "Side-block storage" },
        render: SideBlockTopologyContainer,
      });
      const releaseWrapper = editor.surfaces.registerEditorWrapper(SideLayoutBoundary, "block");
      return () => {
        releaseWrapper();
        releaseStorage();
        releasePage();
      };
    },
  };
}

/** Props for one page occurrence's side-content boundary. */
interface SideLayoutViewProps extends SideLayoutExtensionOptions {
  /** Registry borrowed from the host scope. */
  readonly registry: NonNullable<SideLayoutExtensionOptions["registry"]>;
  /** Existing surface subtree, rendered once. */
  readonly children?: ReactNode;
}

/**
 * Subscribes to the current document and renders lightweight side components.
 *
 * @param props - Shared layout preferences and existing page surface.
 * @param props.registry - Shared read-only access to renderer registrations.
 * @param props.layout - Optional positioning rules for each side column.
 * @param props.defaultWidth - Optional extension-owned side-column preference in CSS pixels.
 * @param props.children - Existing page surface and extensions.
 * @returns A surface and its independently interactive side-content layer.
 */
function SideLayoutView({
  registry,
  layout: layoutOptions,
  defaultWidth,
  children,
}: SideLayoutViewProps) {
  const panel = useReactPanel();
  const connectorMode = useContext(SideLayoutConnectorModeContext);
  const layout = useMemo(
    () =>
      connectorMode === undefined ? layoutOptions : { ...layoutOptions, connectors: connectorMode },
    [connectorMode, layoutOptions],
  );
  const { element: root } = useEditorRoot();
  const document = panel.editor.getDocument();
  const sideBlocks = useSideBlocks(document);
  const revision = useSyncExternalStore(
    (listener) => registry.subscribe(listener),
    () => registry.revision,
    () => registry.revision,
  );
  const blocks = useMemo(
    () =>
      sideBlocks.flatMap((block) => {
        if (block.anchorType !== "block") {
          return [];
        }
        const registration = registry.get(block.type);
        return registration ? [{ block, registration }] : [];
      }),
    [registry, revision, sideBlocks],
  );
  // Content edits must not tear down row reservations when geometry is unchanged.
  const layoutSnapshot = JSON.stringify(
    blocks.map(({ block: { id, anchorId, spacing, placement }, registration }) => ({
      id,
      anchorId,
      spacing,
      placement,
      alignment: registration.layout?.alignment,
      layers: registration.layout?.layers,
      offset: registration.layout?.offset,
    })),
  );
  const blockLayout = useMemo(
    () => JSON.parse(layoutSnapshot) as SideBlockLayout[],
    [layoutSnapshot],
  );
  const boundary = useRef<HTMLDivElement>(null);
  const [positions, setPositions] = useState<Record<string, SideBlockPosition>>(() =>
    Object.create(null),
  );
  useSideBlockLayout(boundary.current, root, blockLayout, layout, setPositions);

  return (
    <div
      ref={boundary}
      className="rivto-side-layout"
      data-side-layout
      data-has-side-blocks={blocks.length > 0}
    >
      <div className="rivto-side-layout-content">{children}</div>
      <div className="rivto-side-layout-layer">
        {blocks.map(({ block, registration }) => (
          <SideBlockItem
            key={block.id}
            block={block}
            position={positions[block.id]}
            component={registration.render}
            document={document}
            defaultWidth={defaultWidth}
            offset={getSideBlockOffset(block.placement, registration.layout?.offset, layout)}
          />
        ))}
      </div>
    </div>
  );
}

/** Inputs for one positioned lightweight side component. */
interface SideBlockItemProps {
  /** Current detached record. */
  readonly block: SideBlock;
  /** Measured position, absent when the anchor is not mounted. */
  readonly position?: SideBlockPosition;
  /** Host-registered renderer for the record type. */
  readonly component: ComponentType<SideBlockRendererProps>;
  /** Borrowed history and plugin-data operations. */
  readonly document: SideBlockStorage;
  /** Extension-owned preference used when this record has no override. */
  readonly defaultWidth?: number;
  /** Extension-owned distance from the editor edge for this item's side. */
  readonly offset?: number;
}

/**
 * Places one renderer outside the document surface and binds its mutations.
 *
 * @param props - Record, renderer, position, and borrowed document operations.
 * @param props.block - Current detached side-block record.
 * @param props.position - Measured top, or undefined for an unmounted anchor.
 * @param props.component - Renderer registered for this record's type.
 * @param props.document - Document owning the record and history.
 * @param props.defaultWidth - Extension preference used until this record is resized.
 * @param props.offset - Optional signed distance from the editor edge in CSS pixels.
 * @returns A positioned renderer hidden until its anchor can be measured.
 */
function SideBlockItem({
  block,
  position,
  component: Component,
  document,
  defaultWidth,
  offset,
}: SideBlockItemProps) {
  const [item, setItem] = useState<HTMLDivElement | null>(null);
  const updateWidth = useCallback(
    (width: number) => {
      updateSideBlockWidth(document, block.id, width);
    },
    [document, block.id],
  );
  const preferredWidth = block.width ?? defaultWidth;
  const style: SideBlockItemStyle = {
    top: position?.top ?? 0,
    visibility: position ? "visible" : "hidden",
    ...(offset === undefined ? {} : { "--rivto-side-block-offset": `${offset}px` }),
    ...(preferredWidth === undefined || block.placement === "full"
      ? {}
      : {
          "--rivto-side-block-preferred-width": `${preferredWidth}px`,
          ...(position ? { "--rivto-side-block-max-width": `${position.maximumWidth}px` } : {}),
        }),
  };
  return (
    <div
      ref={setItem}
      className="rivto-side-block"
      data-side-block-id={block.id}
      data-side-block-placement={block.placement}
      data-side-block-spacing={block.spacing}
      style={style}
    >
      {position?.connector && (
        <svg className="rivto-side-block-connector" aria-hidden="true" data-side-block-connector>
          <path d={position.connector} />
        </svg>
      )}
      <Component
        block={block}
        update={(data) => updateSideBlockData(document, block.id, data)}
        remove={() => deleteSideBlock(document, block.id)}
      />
      {block.placement !== "full" && item && position && (
        <SideBlockWidthHandle
          item={item}
          placement={block.placement}
          width={position.width}
          maximumWidth={position.maximumWidth}
          updateWidth={updateWidth}
        />
      )}
    </div>
  );
}

/**
 * Measures mounted anchors and keeps side components aligned as the page changes.
 *
 * Reserved space is applied to the owning row and restored on cleanup. Missing or
 * virtualized anchors leave their side content hidden until their occurrence mounts.
 *
 * @param boundary - Occurrence-local positioning container, or null before mount.
 * @param root - Current page surface, or null before attachment.
 * @param blocks - Side records in stable creation order.
 * @param layout - Optional positioning rules for each side column.
 * @param setPositions - Publishes positions for mounted anchors.
 * @returns Installs and cleans up layout observers and temporary row margins.
 */
function useSideBlockLayout(
  boundary: HTMLDivElement | null,
  root: HTMLElement | null,
  blocks: readonly SideBlockLayout[],
  layout: SideLayoutOptions | undefined,
  setPositions: (positions: Record<string, SideBlockPosition>) => void,
) {
  useLayoutEffect(() => {
    if (!boundary || !root || !blocks.length) {
      setPositions(Object.create(null));
      return;
    }
    return observeSideBlockLayout(boundary, root, blocks, layout, setPositions);
  }, [boundary, root, blocks, layout, setPositions]);
}

/**
 * Observes one mounted page and releases its temporary layout changes on disposal.
 *
 * @param container - Positioning boundary owned by this view.
 * @param surface - Mounted page surface whose rows serve as anchors.
 * @param blocks - Current side-block layout descriptors.
 * @param layout - Optional positioning rules for each side column.
 * @param setPositions - Publishes current mounted positions.
 * @returns Disposer for observers, event listeners, and temporary row margins.
 */
function observeSideBlockLayout(
  container: HTMLDivElement,
  surface: HTMLElement,
  blocks: readonly SideBlockLayout[],
  layout: SideLayoutOptions | undefined,
  setPositions: (positions: Record<string, SideBlockPosition>) => void,
): () => void {
  const margins: SideBlockMargins = { "margin-top": new Map(), "margin-bottom": new Map() };
  const originalMinHeight = captureInlineStyle(container.style, "min-height");
  const dom = new PanelDOM(surface);
  const anchors = new Map<string, HTMLElement>();
  let frame = 0;
  let lastPositions: Record<string, SideBlockPosition> | undefined;
  const schedule = () => {
    frame ||= requestAnimationFrame(measure);
  };
  const resize = new ResizeObserver(schedule);
  const observed = new Set<Element>();
  /**
   * Recomputes positions and row reservations after DOM or size changes.
   *
   * @returns Updates temporary row margins and visible side-block positions.
   */
  function measure() {
    frame = 0;
    const {
      measured,
      positions: next,
      changed,
    } = measureSideBlockLayout(blocks, dom, container, margins, originalMinHeight, anchors, layout);
    observeMeasuredElements(resize, observed, container, surface, measured);
    if (!lastPositions || !samePositions(lastPositions, next)) {
      lastPositions = next;
      setPositions(next);
    }
    if (changed) {
      schedule();
    }
  }
  const stopEvents = observeSideBlockEvents(surface, container, schedule);
  measure();
  return () => {
    cancelAnimationFrame(frame);
    resize.disconnect();
    stopEvents();
    restoreSideBlockMargins(margins);
    restoreInlineStyle(container.style, "min-height", originalMinHeight);
  };
}

/**
 * Schedules layout after page mutations, window resizing, or ancestor scrolling.
 *
 * @param surface - Mounted page whose subtree changes can move anchors.
 * @param container - Boundary containing the side cards to observe.
 * @param schedule - Callback coalescing layout work into an animation frame.
 * @returns Disposer removing the mutation observer and window listeners.
 */
function observeSideBlockEvents(
  surface: HTMLElement,
  container: HTMLElement,
  schedule: () => void,
): () => void {
  const mutation = new MutationObserver(schedule);
  mutation.observe(surface, { childList: true, characterData: true, subtree: true });
  const layer = container.lastElementChild;
  if (layer) {
    mutation.observe(layer, { childList: true, characterData: true, subtree: true });
  }
  window.addEventListener("resize", schedule);
  window.addEventListener("scroll", schedule, true);
  return () => {
    mutation.disconnect();
    window.removeEventListener("resize", schedule);
    window.removeEventListener("scroll", schedule, true);
  };
}

/**
 * Restores the inline row margins saved by a side-layout occurrence.
 *
 * @param margins - Original margins for rows touched by this occurrence.
 * @returns Restores each row's previous inline value and priority.
 */
function restoreSideBlockMargins(margins: SideBlockMargins): void {
  for (const property of ["margin-top", "margin-bottom"] as const) {
    for (const [row, original] of margins[property]) {
      restoreInlineStyle(row.style, property, original);
    }
  }
}

/** Result of measuring one mounted side-content layer. */
interface MeasuredSideBlockLayout {
  /** Mounted anchor and component measurements. */
  readonly measured: readonly SideBlockMeasurement[];
  /** Positioned component offsets. */
  readonly positions: Record<string, SideBlockPosition>;
  /** Whether updated row spacing requires another measurement. */
  readonly changed: boolean;
}

/**
 * Measures side blocks, applies row reservations, and retains room for overflow.
 *
 * @param blocks - Persisted layout descriptors in creation order.
 * @param dom - Panel-scoped access to mounted anchors.
 * @param container - Positioning boundary holding the side components.
 * @param margins - Original row margins retained for later restoration.
 * @param originalMinHeight - Boundary's inline minimum height before attachment.
 * @param anchors - Cached mounted anchor shells for this page occurrence.
 * @param layout - Optional positioning rules for each side column.
 * @returns Measurements and positions with a flag indicating changed row spacing.
 */
function measureSideBlockLayout(
  blocks: readonly SideBlockLayout[],
  dom: PanelDOM,
  container: HTMLElement,
  margins: SideBlockMargins,
  originalMinHeight: TrackedInlineStyle,
  anchors: Map<string, HTMLElement>,
  layout: SideLayoutOptions | undefined,
): MeasuredSideBlockLayout {
  const connectorMode = layout?.connectors ?? "first";
  const measured = measureSideBlocks(
    blocks,
    dom,
    container,
    container.getBoundingClientRect().top,
    anchors,
    connectorMode,
  );
  const { positions, changed, bottom } = positionSideBlocks(
    measured,
    margins,
    layout,
    connectorMode,
  );
  if (bottom > 0) {
    setGeneratedCssPixels(container.style, "min-height", bottom, originalMinHeight);
  } else {
    restoreInlineStyle(container.style, "min-height", originalMinHeight);
  }
  return { measured, positions, changed };
}

/**
 * Updates resize observation to follow the current mounted anchors and items.
 *
 * @param observer - Observer owned by the current page occurrence.
 * @param observed - Set of elements currently observed by that observer.
 * @param container - Side-layout boundary.
 * @param surface - Page surface containing the virtual tree.
 * @param measurements - Currently mounted anchor and side-item pairs.
 * @returns Updates the observer and the set to match the mounted elements.
 */
function observeMeasuredElements(
  observer: ResizeObserver,
  observed: Set<Element>,
  container: HTMLElement,
  surface: HTMLElement,
  measurements: readonly SideBlockMeasurement[],
): void {
  const next = new Set<Element>([container, surface]);
  const tree = surface.querySelector(`:scope > .${BLOCK_EDITOR_CLASSES.tree}`);
  if (tree) {
    next.add(tree);
  }
  for (const { row, item, connectorCards } of measurements) {
    next.add(row);
    next.add(item);
    for (const card of connectorCards) {
      next.add(card);
    }
  }
  for (const element of observed) {
    if (!next.has(element)) {
      observer.unobserve(element);
      observed.delete(element);
    }
  }
  for (const element of next) {
    if (!observed.has(element)) {
      observed.add(element);
      observer.observe(element);
    }
  }
}

/**
 * Collects mounted block rows and their side components in visual order.
 *
 * @param blocks - Persisted records in stable order.
 * @param dom - Panel-scoped block lookup.
 * @param boundary - Owner of the side component elements.
 * @param origin - Boundary top in viewport pixels.
 * @param anchors - Cached anchor shells belonging to this occurrence.
 * @param connectorMode - Cards whose geometry the selected connector layout needs.
 * @returns Measurements for anchors currently mounted in this occurrence.
 */
function measureSideBlocks(
  blocks: readonly SideBlockLayout[],
  dom: PanelDOM,
  boundary: HTMLElement,
  origin: number,
  anchors: Map<string, HTMLElement>,
  connectorMode: SideLayoutConnectorMode,
): SideBlockMeasurement[] {
  resolveSideBlockAnchors(blocks, dom, anchors);
  // The side layer is the last direct child; avoid scanning the editor tree on each edit.
  const layer = boundary.lastElementChild;
  const items = new Map<string | undefined, HTMLElement>();
  for (const item of layer?.children ?? []) {
    if (item instanceof boundary.ownerDocument.defaultView!.HTMLElement) {
      items.set(item.dataset.sideBlockId, item);
    }
  }
  return blocks
    .flatMap((block) => {
      const anchor = anchors.get(block.anchorId);
      const row = anchor && dom.getRow(anchor);
      const item = items.get(block.id);
      if (!row || !item) {
        return [];
      }
      const rowBounds = row.getBoundingClientRect();
      const itemBounds = item.getBoundingClientRect();
      const connectorCards = getConnectorCards(item, block.placement, connectorMode);
      return [
        {
          ...block,
          row,
          item,
          top: rowBounds.top - origin,
          bottom: rowBounds.bottom - origin,
          height: itemBounds.height,
          rowBounds,
          itemBounds,
          connectorCards,
        },
      ];
    })
    .sort((left, right) => left.top - right.top);
}

/**
 * Selects only the mounted cards whose geometry can affect the connector path.
 *
 * @param item - Side item owning the renderer's cards.
 * @param placement - Physical side or full-width placement.
 * @param mode - Connector layout selected by the extension.
 * @returns Cards to measure and resize-observe in rendered order.
 */
function getConnectorCards(
  item: HTMLElement,
  placement: SideBlockLayout["placement"],
  mode: SideLayoutConnectorMode,
): HTMLElement[] {
  if (placement === "full" || mode === "none") {
    return [];
  }
  if (mode === "first") {
    const first = item.querySelector<HTMLElement>("[data-side-block-card]");
    return first ? [first] : [];
  }
  return [...item.querySelectorAll<HTMLElement>("[data-side-block-card]")];
}

/**
 * Reuses mounted anchors and locates any missing or replaced block shells.
 *
 * @param blocks - Side-block layouts whose anchors are needed.
 * @param dom - Panel-scoped access to mounted block shells.
 * @param anchors - Occurrence-local cache updated with current shells.
 * @returns Updates the cache without retaining detached or foreign-panel elements.
 */
function resolveSideBlockAnchors(
  blocks: readonly SideBlockLayout[],
  dom: PanelDOM,
  anchors: Map<string, HTMLElement>,
): void {
  const anchorIds = new Set(blocks.map((block) => block.anchorId));
  const missing = new Set(anchorIds);
  for (const [id, anchor] of anchors) {
    if (anchor.dataset.blockId === id && dom.root.contains(anchor) && isInPanel(dom.root, anchor)) {
      missing.delete(id);
    } else {
      anchors.delete(id);
    }
  }
  if (missing.size === 1) {
    const id = missing.values().next().value;
    const anchor = id ? dom.findBlock(id) : null;
    if (id && anchor) {
      anchors.set(id, anchor);
    }
  } else if (missing.size > 1) {
    for (const anchor of dom.getBlocks()) {
      const id = anchor.dataset.blockId;
      if (id && missing.has(id)) {
        anchors.set(id, anchor);
      }
    }
  }
}

/**
 * Places side components without overlap and reserves row space when requested.
 *
 * @param measurements - Mounted side blocks in visual anchor order.
 * @param margins - Original row margins retained until cleanup.
 * @param layout - Optional positioning rules for each side column.
 * @param connectorMode - Resolved connector layout for every side item.
 * @returns Absolute offsets, occupied bottom edge, and whether a row margin changed.
 */
function positionSideBlocks(
  measurements: readonly SideBlockMeasurement[],
  margins: SideBlockMargins,
  layout: SideLayoutOptions | undefined,
  connectorMode: SideLayoutConnectorMode,
): { positions: Record<string, SideBlockPosition>; changed: boolean; bottom: number } {
  const positions: Record<string, SideBlockPosition> = Object.create(null);
  const requiredTop = new Map<HTMLElement, number>();
  const requiredBottom = new Map<HTMLElement, number>();
  const mountedRows = new Set(measurements.map(({ row }) => row));
  let reservedBottom = 0;
  const tops = getSideBlockTops(measurements, layout);
  for (const {
    id,
    spacing,
    placement,
    row,
    item,
    top,
    bottom,
    height,
    rowBounds,
    itemBounds,
    connectorCards,
  } of measurements) {
    const itemTop = tops.get(id)!;
    const itemBottom = itemTop + height;
    const connector =
      placement === "full"
        ? undefined
        : getSideBlockConnectorPath({
            anchor: rowBounds,
            anchorY: (top + bottom) / 2 - itemTop,
            cards: connectorCards.map((card) => card.getBoundingClientRect()),
            item: itemBounds,
            mode: connectorMode,
            placement,
          });
    const scale = (item.offsetWidth && itemBounds.width / item.offsetWidth) || 1;
    const viewportWidth =
      item.ownerDocument.defaultView?.innerWidth ?? item.ownerDocument.documentElement.clientWidth;
    const availableWidth =
      placement === "left" ? itemBounds.right / scale : (viewportWidth - itemBounds.left) / scale;
    const maximumWidth = Math.max(
      MIN_SIDE_BLOCK_WIDTH,
      Math.min(MAX_SIDE_BLOCK_WIDTH, availableWidth),
    );
    positions[id] = {
      top: itemTop,
      connector,
      width: itemBounds.width / scale,
      maximumWidth,
    };
    if (spacing === "reserve") {
      // Cards on the same row share the space beyond each edge.
      requiredTop.set(row, Math.max(requiredTop.get(row) ?? 0, top - itemTop));
      requiredBottom.set(row, Math.max(requiredBottom.get(row) ?? 0, itemBottom - bottom));
      reservedBottom = Math.max(reservedBottom, itemBottom);
    }
  }
  const topChanged = applySideBlockMargins(
    "margin-top",
    requiredTop,
    margins["margin-top"],
    mountedRows,
  );
  const bottomChanged = applySideBlockMargins(
    "margin-bottom",
    requiredBottom,
    margins["margin-bottom"],
    mountedRows,
  );
  return { positions, changed: topChanged || bottomChanged, bottom: reservedBottom };
}

/**
 * Applies reserved space while retaining and restoring each row's original margin.
 *
 * @param property - CSS margin property for the edge being reserved.
 * @param required - Extra margin needed for each reserved side item.
 * @param margins - Original row margins retained by the active layout.
 * @param mountedRows - Rows whose side items remain mounted.
 * @returns Whether any inline row margin changed.
 */
function applySideBlockMargins(
  property: keyof SideBlockMargins,
  required: Map<HTMLElement, number>,
  margins: Map<HTMLElement, OriginalMargin>,
  mountedRows: Set<HTMLElement>,
): boolean {
  let changed = false;
  for (const row of new Set([...margins.keys(), ...required.keys()])) {
    let original = margins.get(row);
    if (!original) {
      original = {
        ...captureInlineStyle(row.style, property),
        computed: parseFloat(getComputedStyle(row).getPropertyValue(property)) || 0,
      };
      margins.set(row, original);
    }
    const margin = required.get(row) ?? 0;
    if (margin > 0) {
      const value = original.computed + margin;
      if (setGeneratedCssPixels(row.style, property, value, original)) {
        changed = true;
      }
    } else if (restoreInlineStyle(row.style, property, original)) {
      changed = true;
    }
    if (!mountedRows.has(row)) {
      margins.delete(row);
    }
  }
  return changed;
}

/**
 * Compares offsets to avoid rendering again after an unchanged measurement.
 *
 * @param left - Previously published positions.
 * @param right - Newly measured positions.
 * @returns Whether every ID has the same geometry and connector path.
 */
function samePositions(
  left: Record<string, SideBlockPosition>,
  right: Record<string, SideBlockPosition>,
): boolean {
  const keys = Object.keys(left);
  return (
    keys.length === Object.keys(right).length &&
    keys.every(
      (id) =>
        left[id]?.top === right[id]?.top &&
        left[id]?.connector === right[id]?.connector &&
        left[id]?.width === right[id]?.width &&
        left[id]?.maximumWidth === right[id]?.maximumWidth,
    )
  );
}
