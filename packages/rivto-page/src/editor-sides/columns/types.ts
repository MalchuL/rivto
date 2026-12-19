/**
 * Public operations for extensions contributing temporary content to a Page column
 * and host settings for the columns rendered around one Page.
 * Page-local side content is attached to block identities independently of DOM placement.
 */
import type { ComponentType, CSSProperties, PropsWithChildren, ReactNode } from "react";
import type { SideColumnLayout } from "../layout/types";

/** Column operations borrowed by extensions. Only the layout owner detaches a column. */
export interface SideColumn {
  /** Stable column name within this Page layout. */
  readonly id: string;
  /**
   * Places content after the last item attached to a block.
   *
   * @param blockAnchorId - Existing, accessible block ID, including a block with an unmounted row.
   * @param content - Temporary content retained by the Page.
   * @returns The new item's removal key.
   * @throws If detached, the ID is blank or inaccessible, or insertion or notification fails.
   */
  append(blockAnchorId: string, content: ReactNode): string;
  /**
   * Places content before the first item attached to a block.
   *
   * @param blockAnchorId - Existing, accessible block ID, including a block with an unmounted row.
   * @param content - Temporary content retained by the Page.
   * @returns The new item's removal key.
   * @throws If detached, the ID is blank or inaccessible, or insertion or notification fails.
   */
  prepend(blockAnchorId: string, content: ReactNode): string;
  /**
   * Inserts one item into a block's list and publishes the new order.
   *
   * @param blockAnchorId - Existing, nonblank block ID preserved as supplied without checking the DOM.
   * @param index - Zero-based position within this block, including the end.
   * @param content - Temporary React content held by reference.
   * @returns Stable item ID allocated by the layout, using crypto.randomUUID() by default.
   * @throws If detached, the anchor is inaccessible, the position is invalid, ID generation or observation fails,
   * or a subscriber fails after insertion.
   */
  insert(blockAnchorId: string, index: number, content: ReactNode): string;
  /**
   * Removes one item without changing the identity of its siblings.
   *
   * @param itemId - Key returned by an insertion into this column.
   * @returns False without notification when the item is absent or the column detached.
   * @throws If releasing the last block observer or notifying subscribers fails after removal.
   */
  remove(itemId: string): boolean;
  /**
   * Clears every item at one anchor or throughout this column.
   *
   * @param blockAnchorId - Block to clear. Omit to release all groups.
   * @returns Publishes once if any content was removed.
   * @throws If releasing the last block observer or notifying subscribers fails after removal.
   */
  clear(blockAnchorId?: string): void;
}

/** One temporary contribution retained even while its anchor is outside the viewport. */
export interface SideColumnItem {
  /** Stable removal key for this item, independent of its position. */
  readonly id: string;
  /** Original block ID supplied by the extension. The model never retains a DOM node. */
  readonly blockAnchorId: string;
  /**
   * The React node supplied for this item, such as `<Comment />` in
   * `comments.append("block-1", <Comment />)`. The column keeps the caller's
   * content by reference without rendering or serializing it. The default
   * `bridge.Item` displays this content beside the corresponding block.
   */
  readonly content: ReactNode;
}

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
 * Gives `bridge.Item` one entry from the current column snapshot.
 *
 * The renderer passes the entry through unchanged so the bridge can associate
 * the same content with the same block across insertions and removals.
 */
export type SideColumnItemViewProps = {
  /** One entry from the column snapshot, including its stable ID, block anchor and React content. */
  readonly item: SideColumnItem;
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
  readonly Item: ComponentType<SideColumnItemViewProps>;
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
  /** Current entries in snapshot order, empty until the first item is added. */
  readonly items: readonly SideColumnItem[];
};

/**
 * Captures one column's registration and ordered items when the layout is read.
 *
 * `EditorSides` reads this immutable snapshot to choose the column renderer.
 * Keeping that component alongside its items avoids a second lookup by
 * column ID. The mounted Page supplies the bridge separately, so a change
 * of bridge leaves this snapshot and the controller's registrations intact.
 *
 * Adding a comment produces a new snapshot for that column with the same
 * component in `render` and an additional entry in `items`. Previously read
 * snapshots keep their original lists.
 */
export interface SideColumnSnapshot {
  /** Column identity within the owning Page. The host can reuse it after removal. */
  readonly id: string;
  /**
   * React component for the entire column. After `addColumn("comments", CommentsColumn)`,
   * this field holds the original `CommentsColumn` reference. React renders
   * `<CommentsColumn bridge={bridge} items={column.items} />` with the Page's
   * chosen components and the current entries from this snapshot.
   *
   * When the host omits the component, the controller stores `undefined`.
   * Other snapshot sources may omit this field. In both cases the default
   * renderer places all items inside one `bridge.Column` in snapshot order.
   */
  readonly render?: ComponentType<SideColumnRenderProps>;
  /** Groups in first insertion order, with list order preserved inside each block. */
  readonly items: readonly SideColumnItem[];
}
