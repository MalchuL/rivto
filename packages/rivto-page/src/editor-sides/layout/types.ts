import type { EditorSide, EditorSideColumnOptions } from "../types";

/** Absolute position of a mounted editor side in its editor occurrence. */
export type EditorSidePosition = {
  /** Top offset from the editor boundary in CSS pixels. */
  readonly top: number;
  /** Connector path in coordinates relative to the side item, when a handle is mounted. */
  readonly connector?: string;
  /** Current rendered item width in local CSS pixels. */
  readonly width: number;
  /** Available viewport width beyond the item's pinned page-facing edge. */
  readonly maximumWidth: number;
};

/** Fields that affect the placement of one editor side component. */
export type EditorSideLayout = Pick<
  EditorSide,
  "id" | "blockAnchorId" | "spacing" | "placement"
> & {
  /** Host alignment for this renderer type, or undefined to use the column default. */
  readonly alignment?: EditorSideColumnOptions["alignment"];
  /** Host collision layers, or undefined for the shared default layer. */
  readonly layers?: readonly string[];
  /** Type-specific horizontal offset tracked because it changes connector geometry. */
  readonly offset?: number;
};

/** Measured geometry for one visible editor side layout descriptor. */
export type EditorSideMeasurement = EditorSideLayout & {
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
};
