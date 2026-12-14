import type { SideColumnOptions } from "../side-column";
import type { EditorSideLayoutItem } from "./geometry/types";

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

/** Measurements shared by items and columns anchored to one visible block. */
export type EditorSideAnchor = Pick<
  EditorSideLayoutItem,
  "top" | "bottom" | "blockTop" | "blockBottom"
> & {
  /** Block shell containing the row and its visible descendants. */
  readonly anchor: HTMLElement;
  /** Anchor's own row, excluding its descendants. */
  readonly row: HTMLElement;
  /** Anchor row bounds from the current layout pass in viewport coordinates. */
  readonly rowBounds: DOMRect;
};

/** Measured geometry for one visible side component in its column. */
export type EditorSideMeasurement = EditorSideLayoutItem &
  EditorSideAnchor & {
    /** Physical column and its reservation policy during this measurement. */
    readonly options: Required<SideColumnOptions>;
    /** Side component whose height is measured. */
    readonly item: HTMLElement;
    /** Side component bounds from the current layout pass. */
    readonly itemBounds: DOMRect;
    /** Cards whose size can affect the selected connector mode. */
    readonly connectorCards: readonly HTMLElement[];
  };
