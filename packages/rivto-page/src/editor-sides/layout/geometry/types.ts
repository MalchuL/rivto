/**
 * Pure vertical geometry for components anchored to a block in one side column.
 *
 * The four anchor offsets share the positioning container's top as their origin.
 * The side item's height is a length. Its vertical position is calculated later.
 *
 * ```text
 * 0 px ───────────────── top of positioning container ───────────────
 *
 *                 item.anchor                       item
 * blockTop    ┌──────────────────────────┐
 * rowTop      │ ┌──────────────────────┐ │     ┌──────────────┐ ┬
 *             │ │ Anchor row           │ │     │              │ │
 * rowBottom   │ └──────────────────────┘ │     │ Side item    │ │ height
 *             │     ┌──────────────────┐ │     │              │ │
 *             │     │ Child row        │ │     └──────────────┘ ┴
 *             │     └──────────────────┘ │
 * blockBottom └──────────────────────────┘
 * ```
 */
export interface BlockAnchorMeasurement {
  /** Original block ID used to collect one ordered group of components. */
  readonly id: string;
  /** Top of the anchor's own row relative to the positioning container in CSS pixels. */
  readonly rowTop: number;
  /** Bottom of the same row, excluding descendants, in the same coordinate system. */
  readonly rowBottom: number;
  /** Top of the owning block shell including its visible descendants. */
  readonly blockTop: number;
  /** End of the owning block shell including its visible descendants. */
  readonly blockBottom: number;
}

/** One measured side item and the block it follows during this layout pass. */
export interface SideColumnItemMeasurement {
  /** Stable item ID used in the resulting position map. */
  readonly id: string;
  /** Item height in CSS pixels. */
  readonly height: number;
  /** All items attached to this block can share the same measurement. */
  readonly anchor: BlockAnchorMeasurement;
}

/** Vertical placement rules for a single column, supplied for each calculation. */
export interface SideColumnLayout {
  /**
   * Nonnegative gap in CSS pixels within a stack and between non-overlapping stacks.
   * Items attached to the same block always keep this gap, even with overlap set to "allow".
   *
   * ```text
   * Block B     ┌──────────┐
   *             │ Item B1  │
   *             └──────────┘
   *                          ↕ gap
   *             ┌──────────┐
   *             │ Item B2  │
   *             └──────────┘
   * ```
   */
  readonly gap: number;
  /**
   * Top, center and bottom use the anchor row. Before and after use the visible subtree.
   * Each label shows an alternative alignment for the entire stack attached to block B,
   * before resolving collisions with stacks attached to blocks A and C.
   *
   * ```text
   * ┌──────────────────────┐
   * │ Block A              │
   * └──────────────────────┘
   *
   * ┌──────────────────────┐ ── before  (stack ends here)
   * │ ┌──────────────────┐ │ ── top     (stack starts here)
   * │ │ Block B row      │ │ ── center  (stack midpoint)
   * │ └──────────────────┘ │ ── bottom  (stack ends here)
   * │     ┌──────────────┐ │
   * │     │ Child of B   │ │
   * │     └──────────────┘ │
   * └──────────────────────┘ ── after   (stack starts here)
   *
   * ┌──────────────────────┐
   * │ Block C              │
   * └──────────────────────┘
   * ```
   */
  readonly alignment: "before" | "top" | "center" | "bottom" | "after";
  /**
   * Push later stacks down, share displacement across collisions, or allow stacks to overlap.
   * For example, two 50px stacks starting at 100px and 130px need 30px more separation
   * to leave a 10px gap. Each range below shows the resulting top and bottom in CSS pixels.
   *
   * With "top" alignment, stack A starts at block A and stack B at block B before
   * collision resolution. The document stays fixed. Read each column from top to
   * bottom on the same vertical axis. A + B means both stacks occupy that interval.
   *
   * ```text
   * CSS px     Document       allow          down           uniform
   *                          (overlap)      (B ↓ 30px)     (A up, B down)
   *  70–85   │ Previous │
   *  85–100  │          │                                  │   A   │ ↑ 15px
   *          ├──────────┤
   * 100–130  │ Block A  │    │   A   │      │   A   │      │   A   │
   *          ├──────────┤
   * 130–135  │ Block B  │    │ A + B │      │   A   │      │   A   │
   * 135–145  │          │    │ A + B │      │   A   │       ↕ 10px
   * 145–150  │          │    │ A + B │      │   A   │      │   B   │ ↓ 15px
   * 150–160  │          │    │   B   │       ↕ 10px        │   B   │
   *          ├──────────┤
   * 160–180  │ Next     │    │   B   │      │   B   │      │   B   │
   * 180–195  │          │                   │   B   │      │   B   │
   * 195–210  │          │                   │   B   │
   *
   *             Stack A       Stack B       Space between stacks
   * allow       100–150       130–180       20px overlap
   * down        100–150       160–210       10px gap
   * uniform      85–135       145–195       10px gap
   * ```
   */
  readonly overlap: "down" | "uniform" | "allow";
}
