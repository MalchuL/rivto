/** Layout inputs and measured geometry shared by the Page observer and React views. */
import type { EditorSideLayoutItem } from "./geometry/types";

/** Vertical rules provided by a mounted SideColumn. */
export interface SideColumnLayout {
  /** Minimum space between stacked components in CSS pixels. Defaults to 8. */
  readonly gap: number;
  /** Center on the row by default. Before and after use the whole visible subtree. */
  readonly alignment: "before" | "top" | "center" | "bottom" | "after";
  /** Reserve space around the block by default. Flow leaves page content in place. */
  readonly spacing: "reserve" | "flow";
  /** Resolve collisions between groups by pushing later groups down by default. */
  readonly overlap: "down" | "uniform" | "allow";
}

/** Elements and scheduling owned by one mounted Page occurrence. */
export type SideLayoutElements = {
  /** Live item frames keyed by the Page-wide item ID, including hidden frames. */
  readonly frames: Map<string, HTMLElement>;
  /** Mounted wrappers and their current vertical policy keyed by column ID. */
  readonly columns: Map<string, { element: HTMLDivElement; options: SideColumnLayout }>;
  /**
   * Requests a new measurement after the renderer changes its vertical policy.
   *
   * @returns Schedules a single frame while this Page is observed.
   */
  schedule?: () => void;
};

/** Viewport coordinates measured together for the current editor and its positioning boundary. */
export type SideLayoutBounds = {
  /** Border box of the BlockEditor surface in viewport CSS pixels. */
  readonly editorRect: DOMRectReadOnly;
  /** Border box of the positioning boundary in the same viewport coordinates. */
  readonly containerRect: DOMRectReadOnly;
};

/** Absolute position of a mounted editor side in its editor occurrence. */
export type EditorSidePosition = {
  /** Reservation policy published with each mounted frame. */
  readonly spacing: SideColumnLayout["spacing"];
  /** Physical side relative to the editor, or center for overlapping content. */
  readonly placement: "left" | "center" | "right";
  /** Top offset from the editor boundary in CSS pixels. */
  readonly top: number;
  /** Connector path in coordinates relative to the side item, when a handle is mounted. */
  readonly connector?: string;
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
    readonly options: SideColumnLayout;
    /** Side component whose height is measured. */
    readonly item: HTMLElement;
    /** Side component bounds from the current layout pass. */
    readonly itemBounds: DOMRect;
    /** Cards whose size can affect the selected connector mode. */
    readonly connectorCards: readonly HTMLElement[];
  };
