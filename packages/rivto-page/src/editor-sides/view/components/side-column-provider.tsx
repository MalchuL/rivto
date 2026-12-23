/** Connect the renderer chosen at registration to the components chosen by this Page. */
import { createContext, memo, useMemo } from "react";
import type { SideColumnBridge, SideColumnRenderProps } from "../../bridge";
import type { SideColumnSnapshot } from "../../columns";
import type { SideColumnRegistrations, SideItemAnchor } from "../../layout";

/** Snapshot and implementation for one column, plus the Page's DOM registrations. */
type SideColumnProviderProps = SideColumnRegistrations & {
  /** Current column and ordered items, stable across changes to other columns. */
  readonly column: SideColumnSnapshot;
  /** Column and item components selected for every renderer on this Page. */
  readonly bridge: SideColumnBridge;
};

/** Anchored placement needs the identity and item order of this column and the Page's registrations. */
type SideColumnContextValue = SideColumnRegistrations & {
  /** Column name used to register its placement rules and ordered side items during commit. */
  readonly columnId: string;
  /** Borrowed in snapshot order even when the host reorders its JSX or omits some wrappers. */
  readonly items: readonly SideItemAnchor[];
};

/**
 * Connects a mounted `SideColumnView` to its column ID, ordered items and DOM registrations.
 * Each provider belongs to one column in one `EditorSides` tree, so two Pages
 * can both have a "comments" column without sharing items or layout rules.
 */
export const SideColumnContext = createContext<SideColumnContextValue | null>(null);

/**
 * Supplies the Page's bridge and the snapshot's ordered items to one renderer.
 *
 * For `addColumn("comments", CommentsColumn)`, the React tree after one
 * `comments.append("block-1", <Comment />)` looks like this with the default bridge.
 *
 * ```text
 * SideColumnProvider                     receives the "comments" snapshot
 * └─ SideColumnContext.Provider          supplies column ID, item order and DOM registrations
 *    └─ CommentsColumn                   receives { bridge, items }
 *       └─ bridge.Column                 SideColumnView registers placement rules and ordered items
 *          └─ SideItemRegistrationContext.Provider
 *             │                          supplies only registerItemElement
 *             └─ bridge.Item             SideItemView registers the item's div
 *                └─ Comment              item.content attached to "block-1"
 * ```
 *
 * When `column.render` is absent, `DefaultSideColumn` uses that same bridge
 * to display every item. If the registered component returns `null` or just
 * `<div />`, React uses that result as is. Items the renderer omits stay in the
 * snapshot but have no DOM wrappers for the anchored layout to position.
 *
 * The provider adds no DOM wrapper. Reusing the bridge, snapshot and registration
 * callbacks skips this renderer on sibling column edits. Host state and context
 * can still change its rules or hide the entire column by returning null.
 *
 * @param props - Snapshot, bridge and registrations borrowed from EditorSides.
 * @param props.column - One column's optional renderer and current items for all its blocks.
 * @param props.bridge - Components supplied to the registered or default renderer.
 * @param props.registerColumnLayout - Registers the mounted view's vertical rules and ordered side items.
 * @param props.registerItemElement - Registers each committed wrapper by its stable item ID.
 * @returns The selected renderer inside this column's private layout context.
 */
export const SideColumnProvider = memo(function SideColumnProvider(props: SideColumnProviderProps) {
  const { column, bridge, registerColumnLayout, registerItemElement } = props;
  const Renderer = column.render ?? DefaultSideColumn;
  const context = useMemo(
    () => ({ columnId: column.id, items: column.items, registerColumnLayout, registerItemElement }),
    [column.id, column.items, registerColumnLayout, registerItemElement],
  );
  return (
    <SideColumnContext.Provider value={context}>
      <Renderer bridge={bridge} items={column.items} />
    </SideColumnContext.Provider>
  );
});

/**
 * Displays all items in snapshot order when the host omitted a renderer.
 *
 * @param props - The same inputs that a registered renderer would receive.
 * @param props.bridge - Supplies the column wrapper and the view of one item.
 * @param props.items - Ordered items with stable keys across sibling insertions.
 * @returns A column using the selected bridge's default settings, even when empty.
 */
function DefaultSideColumn({ bridge, items }: SideColumnRenderProps) {
  return (
    <bridge.Column>
      {items.map((item) => (
        <bridge.Item key={item.id} item={item} />
      ))}
    </bridge.Column>
  );
}
