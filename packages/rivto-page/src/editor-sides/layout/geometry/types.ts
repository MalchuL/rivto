/** Pure vertical geometry for components anchored to a block in one side column. */
export interface EditorSideLayoutItem {
  /** Stable item ID used in the resulting position map. */
  readonly id: string;
  /** Original block ID used to collect one ordered group of components. */
  readonly blockAnchorId: string;
  /** Item height in CSS pixels. */
  readonly height: number;
  /** Anchor row's top offset. */
  readonly top: number;
  /** Anchor row's bottom offset. */
  readonly bottom: number;
  /** Top of the owning block shell including its visible descendants. */
  readonly blockTop: number;
  /** End of the owning block shell including its visible descendants. */
  readonly blockBottom: number;
}
