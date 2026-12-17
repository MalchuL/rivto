/**
 * Describes how one side column places its items beside the document.
 *
 * All items attached to the same block in this column form a vertical list,
 * called a stack. For example, two comments beside one paragraph form one
 * stack. A comment beside the next paragraph starts a second stack.
 *
 * `gap` separates items. `alignment` places each stack relative to its block.
 * `overlap` determines what happens when two stacks compete for the same space.
 * `spacing` determines whether the document makes extra room for side items.
 * Each column supplies its own settings for every calculation.
 */
export interface SideColumnLayout {
  /**
   * Distance in CSS pixels between consecutive items on the same block. Use zero
   * to let them touch. The value must be nonnegative and also sets the minimum
   * distance between stacks when the column prevents overlap.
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
   * Where to place the entire stack relative to the document block it belongs to.
   * "top", "center" and "bottom" line up the corresponding edges or centers of
   * the stack and the block's own row. "before" and "after" place the stack
   * outside the whole block, including its visible children.
   *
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
   * How to place stacks for different blocks when the requested gap would not fit.
   *
   * - "allow" keeps both stacks aligned with their blocks even if they overlap.
   * - "down" keeps the first stack in place and pushes later ones down as needed.
   * - "uniform" shares the adjustment across neighboring stacks. An earlier
   *   stack can move up while a later one moves down.
   *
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
  /**
   * Whether a side item can add space above or below its document block.
   *
   * "reserve" adds margins where the aligned item extends beyond the block.
   * For example, a 50px note aligned to the top of a 30px block needs 20px
   * below it. Moving that note to avoid another note adds no further margin.
   *
   * "flow" leaves the document in place. The overlap rule still applies to
   * the notes. Items with CSS position "static" already take up space in the
   * document, so neither mode adds margins for them.
   */
  readonly spacing: "reserve" | "flow";
}
