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
  /** Anchor row's top offset. */
  readonly top: number;
  /** Anchor row's bottom offset. */
  readonly bottom: number;
};
