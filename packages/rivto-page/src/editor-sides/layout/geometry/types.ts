import type { EditorSidePlacement, EditorSideColumnOptions } from "../../types";

/** Geometry needed to place one item relative to its anchor row and reserve space in its collision layers. */
export type EditorSideLayoutItem = {
  /** Stable item ID used in the resulting position map. */
  readonly id: string;
  /** Physical side, or full width across both sides. */
  readonly placement: EditorSidePlacement;
  /** Item height in CSS pixels. */
  readonly height: number;
  /** Nonempty list of host-defined layers, or undefined for the implicit layer. */
  readonly layers?: readonly string[];
  /** Optional alignment overriding the column default. */
  readonly alignment?: EditorSideColumnOptions["alignment"];
  /** Alignment top, or the end of the visible block for a reserved full-width item. */
  readonly top: number;
  /** Alignment bottom, or the end of the visible block for a reserved full-width item. */
  readonly bottom: number;
};
