import type { ComponentType } from "react";

/** How a editor side affects the vertical position of following content. */
export type EditorSideSpacing = "reserve" | "flow";

/** Where the editor side component is displayed relative to the page. */
export type EditorSidePlacement = "left" | "right" | "full";

/** Persisted, flat side content associated with one document object. */
export interface EditorSide {
  /** Stable record identity. */
  readonly id: string;
  /** Document object ID; missing anchors retain their data until restored or removed. */
  readonly anchorId: string;
  /** Document object family containing the anchor. */
  readonly anchorType: "block" | "element";
  /** Renderer registration selected by the owning extension. */
  readonly type: string;
  /** Whether this side reserves vertical space. */
  readonly spacing: EditorSideSpacing;
  /** Left or right side, or full available editor width. */
  readonly placement: EditorSidePlacement;
  /** Preferred side-column width in CSS pixels; full-width placement ignores it. */
  readonly width?: number;
  /** Creation timestamp in Unix milliseconds, used with ID for stable ordering. */
  readonly createdAt: number;
  /** Portable data interpreted by the registered renderer. */
  readonly data: unknown;
}

/** Props received by a registered lightweight editor side component. */
export interface EditorSideRendererProps {
  /** Detached, current editor side record. */
  readonly side: EditorSide;
  /**
   * Asks the host to replace this side's renderer data.
   *
   * @param data - New portable value for the renderer.
   * @returns Whether the host updated the side.
   * @throws Propagates errors from the host update callback.
   */
  readonly update: (data: unknown) => boolean;
  /**
   * Asks the host to remove this side by its stable identity.
   *
   * @returns Whether the record was removed.
   */
  readonly remove: () => boolean;
}

/** React renderer and presentation registered together for one persisted editor side type. */
export interface EditorSideRegistration {
  /** Nonblank persisted type resolved by the editor side surface. */
  readonly type: string;
  /** Component rendering each occurrence of this type. */
  readonly render: ComponentType<EditorSideRendererProps>;
  /** Presentation overrides used by all occurrences of the registered type. */
  readonly layout?: {
    /** Preferred alignment before collision handling. */
    readonly alignment?: EditorSideColumnOptions["alignment"];
    /** Signed distance from the page edge, in CSS pixels. */
    readonly offset?: number;
    /** Nonempty collision layer names; omitted cards share the implicit layer. */
    readonly layers?: readonly string[];
  };
}
/** Connector presentation shared by every non-full-width side item. */
export type EditorSideConnectorMode = "all" | "none" | "first" | "center";

/** Layout policies for one independent editor side column. */
export interface EditorSideColumnOptions {
  /** Alignment of an isolated item to its anchor row. */
  readonly alignment?: "center" | "top";
  /** Signed CSS pixel distance from the editor edge to the nearest editor side edge. */
  readonly offset?: number;
  /** Direction in which overlapping items are displaced. */
  readonly overlap?: "down" | "uniform";
}

/** Optional policies for editor side columns and individual renderer types. */
export type EditorSideLayoutOptions = {
  /** Connector layout for side items; defaults to the first mounted card. */
  readonly connectors?: EditorSideConnectorMode;
  /** Policies for left-side items. */
  readonly left?: EditorSideColumnOptions;
  /** Policies for right-side items. */
  readonly right?: EditorSideColumnOptions;
};
