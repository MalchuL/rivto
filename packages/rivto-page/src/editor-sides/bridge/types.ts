/**
 * Host settings for the columns rendered around one Page and the components
 * shared by the Page's bridge and each registered column renderer.
 */
import type { ComponentType, CSSProperties, PropsWithChildren } from "react";
import type { SideItem } from "../columns/types";
import type { SideColumnLayout } from "../layout/types";

/**
 * Describes how `bridge.Column` presents the children of a column renderer.
 *
 * The host supplies these props inside the React component it registers with
 * `addColumn`. Omit the component to use the bridge's defaults. The default
 * bridge positions columns against the layout container shared by the editor
 * and all its side items. The geometry and defaults below apply to this bridge.
 * Multiple columns on the same edge need distinct offsets to sit side by side.
 *
 * The vertical settings follow SideColumnLayout. By default stacks are centered
 * on their rows, keep an 8px gap, push later stacks down and reserve space.
 *
 * For an 800px container, a width of "25%" gives each column 200px. With
 * offset 12, the left and right columns leave a 12px gap at the Page edge.
 * The center column's midpoint moves from 400px to 412px.
 *
 * ```text
 *                    x=0                            x=800
 *                     ┌───────── Page ─────────────────┐
 *  ┌───────────┐      │ Block A                        │      ┌───────────┐
 *  │ Left note │← 12 →│ Block B                        │← 12 →│Right note │
 *  └───────────┘      │        ┌── Center note ─┐      │      └───────────┘
 * -212       -12      │       312      412     512     │     812        1012
 *                     └────────────────────────────────┘
 * ```
 */
export interface SideColumnOptions extends Partial<SideColumnLayout> {
  /** Physical edge outside the Page or its horizontal center. Defaults to "right". */
  readonly position?: "left" | "right" | "center";
  /**
   * Column width as a finite positive number of CSS pixels or a positive decimal
   * percentage of the layout container's width. Defaults to 280px. Percentages
   * can exceed 100%. For example, "12.5%" grows from 100px to 150px as the
   * container grows from 800px to 1200px.
   *
   * Changing the width keeps the edge facing the Page fixed for left and right
   * columns, or the midpoint fixed for a centered column. The column reserves
   * no horizontal space, so the editor keeps its full width.
   */
  readonly width?: number | `${number}%`;
  /**
   * Horizontal shift in signed, finite CSS pixels. Defaults to 0.
   *
   * For "left" and "right", zero places the column flush against the outside
   * of the corresponding container edge. Positive values move it outward and
   * negative values move it inward. For a 200px column, 16 leaves a 16px gap
   * and -16 places 16px of the column over the Page.
   *
   * For "center", zero aligns the column and container midpoints. Positive
   * values shift the column right and negative values shift it left.
   */
  readonly offset?: number;
  /** Host classes applied to the column wrapper alongside its data-side-column attribute. */
  readonly className?: string;
  /** Inline styles merged after the default horizontal placement on the column wrapper. */
  readonly style?: CSSProperties;
}

/**
 * Combines the renderer's presentation options with the children of `bridge.Column`.
 *
 * The default bridge positions each `bridge.Item` beside its block. The host
 * supplies the placement of any additional children, such as a column toolbar.
 */
export type SideColumnViewProps = PropsWithChildren<SideColumnOptions>;

/**
 * Gives `bridge.Item` one `SideItem` from the current column snapshot.
 *
 * The renderer passes the side item through unchanged so the bridge can associate
 * the same content with the same block across insertions and removals.
 */
export type SideItemViewProps = {
  /** One side item from the column snapshot, including its stable ID, block anchor and React content. */
  readonly item: SideItem;
};

/**
 * Supplies the two React components a column renderer uses to display its items.
 *
 * `EditorSides` chooses the bridge for the mounted Page. The default bridge
 * measures each item and positions it beside its block. Another bridge can
 * display the same items in a list without changing the registered renderer.
 *
 * Reuse the bridge object across renders so memoized columns can skip unrelated
 * changes. Replacing either component type can remount its descendants and
 * discard local React state, including unfinished drafts.
 */
export interface SideColumnBridge {
  /** Wraps the renderer's children and applies the column's presentation options. */
  readonly Column: ComponentType<SideColumnViewProps>;
  /** Displays one item's content. Use the item's stable ID as its React key. */
  readonly Item: ComponentType<SideItemViewProps>;
}

/**
 * Props supplied to the component registered with `addColumn`.
 *
 * Render one `bridge.Column` and place a keyed `bridge.Item` inside it for
 * each item to display. The renderer can include its own controls alongside
 * the items or return `null` to hide the whole column without clearing it.
 * The default bridge stacks visible items at each block in snapshot order,
 * even when the renderer lists those items in a different order in JSX.
 */
export type SideColumnRenderProps = {
  /** Column and item components selected by the enclosing Page view. */
  readonly bridge: SideColumnBridge;
  /** Current side items in snapshot order, empty until the first item is added. */
  readonly items: readonly SideItem[];
};
