/** Vertical layout rules and commit-time registrations for the Page's anchored columns. */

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
   * Set "auto" to read the editor surface's computed `--rivto-block-gap` on each layout pass.
   * The default bridge uses zero for negative values or gaps without a resolved pixel length.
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
  readonly gap: number | "auto";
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

/**
 * Identifies one side item by its stable key and the document block it follows.
 * The view lends the `SideItem` objects from the snapshot directly. Layout needs only these IDs
 * to find the wrapper and the editor's block regions, even for complex content.
 */
export interface SideItemAnchor {
  /** Stable item ID used to find the mounted wrapper across all columns of this Page. */
  readonly id: string;
  /** Document block whose row or subtree determines this item's position. */
  readonly blockAnchorId: string;
}

/** One mounted column's settings and item order, replaced together on either change. */
export interface SideColumnLayoutRegistration {
  /** Vertical placement rules supplied by the mounted column view. */
  readonly layout: SideColumnLayout;
  /** Snapshot order within each block. Side items without mounted wrappers are skipped. */
  readonly items: readonly SideItemAnchor[];
}

/**
 * Connects the mounted column and its item wrappers to the layout of one Page.
 *
 * Each `EditorSides` owns a `SideColumnLayoutController`. The column provider
 * shares its stable registration callbacks, column ID and ordered items in a
 * private React context. A host renderer only needs the bridge and its items.
 * `SideColumnView` registers the column's rules and ordered items together.
 * Its children receive only the callback for registering their DOM wrappers
 * when React commits them. Only the owning hook attaches the layout controller
 * to the editor surface and releases that attachment.
 */
export interface SideColumnRegistrations {
  /**
   * Installs the mounted column's vertical rules and item order for the next measurement.
   *
   * @param columnId - Column ID from this Page's snapshot.
   * @param layout - Rules for this occurrence of SideColumnView.
   * @param items - Borrowed side items for this column in snapshot order. A renderer
   * can show a subset or emit wrappers in a different order without reordering a stack.
   * @returns A disposer removing only this registration and requesting a fresh layout.
   * @throws If a column mounted after the editor starts observation for its
   * waiting item wrappers and initial measurement or observer setup fails.
   */
  readonly registerColumnLayout: (
    columnId: string,
    layout: SideColumnLayout,
    items: readonly SideItemAnchor[],
  ) => () => void;
  /**
   * Makes an item wrapper available to the enclosing Page's layout observer.
   *
   * The column passes the same callback to all of its mounted items. Each
   * item registers its own element before the parent measures the column.
   *
   * @param itemId - Item ID unique across this Page's columns. Several items can share a block anchor.
   * @param element - Mounted DOM wrapper whose height determines item placement.
   * @returns A disposer that removes the entry only if it still points to this
   * wrapper. A newer wrapper for the same ID keeps its registration.
   * @throws If a previously empty column receives its first mounted item and
   * starting observation or measuring the newly available layout fails.
   */
  readonly registerItemElement: (itemId: string, element: HTMLElement) => () => void;
}
