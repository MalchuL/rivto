/** Anchored implementation of bridge.Column outside the editable block tree. */
import { useContext, useLayoutEffect, useMemo } from "react";
import type { SideColumnViewProps } from "../../bridge";
import { sideColumnStyle, validateSideColumnLayout } from "../utils";
import { SideColumnContext } from "./side-column-provider";
import { SideItemRegistrationContext } from "./side-item-view";

/**
 * Positions the renderer's children in a column alongside the Page or over its center.
 *
 * Render one `bridge.Column` inside the component supplied to `addColumn`.
 * For example, `<bridge.Column position="left">` gets its column ID from the
 * nearest provider. The renderer supplies presentation options and children.
 * Only the selected `bridge.Item` children register DOM wrappers for measurement.
 * The layout follows snapshot order when placing them, even if a renderer
 * omits some items or adds its own controls around them. The host positions
 * its toolbar separately. The measured stack includes only the item wrappers.
 * This view registers the column's vertical rules and ordered side items from the snapshot
 * together. Changes to either replace only this column's registration. The view
 * shares the Page's stable item registration callback with its mounted children
 * through context, so an insertion leaves their existing DOM refs in place.
 * Unmounting the view releases these DOM registrations from
 * `SideColumnLayoutController`. The host's `SideColumnsController` retains
 * the column and its items for the next mount.
 *
 * The host can change the column width without replacing the mounted notes.
 * Percentage widths follow the Page container. The browser reports changes
 * in item size after text reflows to the existing layout observer. Changes to
 * vertical rules request a measurement even if no element changed size.
 *
 * @param props - Column presentation and children supplied by the renderer.
 * @param props.children - Keyed item views and any host content such as a toolbar.
 * @param props.position - Physical edge or center of the Page. Defaults to "right".
 * @param props.width - Positive pixel count or decimal percentage. Defaults to 280px.
 * @param props.offset - Signed horizontal shift in CSS pixels. Defaults to zero.
 * @param props.alignment - Stack placement relative to its block. Defaults to "center".
 * @param props.gap - Nonnegative distance between items in CSS pixels or "auto"
 * to follow the editor surface's `--rivto-block-gap` theme value. Defaults to 8.
 * @param props.overlap - Collision policy for neighboring stacks. Defaults to "down".
 * @param props.spacing - Whether to reserve space around blocks. Defaults to "reserve".
 * @param props.className - Additional CSS classes for the column wrapper.
 * @param props.style - Inline overrides applied after horizontal placement.
 * @returns An absolutely positioned column whose wrappers retain their identity on insertion.
 * @throws If rendered outside a column registered with EditorSides.
 * @throws RangeError for invalid dimensions, placement or stack rules.
 * @throws If mounting a delayed column starts observation and the initial measurement fails.
 */
export function SideColumnView(props: SideColumnViewProps) {
  const context = useContext(SideColumnContext);
  if (!context) {
    throw new Error(
      "SideColumnView requires a column registered with addColumn inside EditorSides",
    );
  }
  const { columnId, items, registerColumnLayout, registerItemElement } = context;
  const { alignment = "center", gap = 8, overlap = "down", spacing = "reserve" } = props;
  const layout = useMemo(
    () => ({ alignment, gap, overlap, spacing }),
    [alignment, gap, overlap, spacing],
  );
  validateSideColumnLayout(layout);
  useLayoutEffect(
    () => registerColumnLayout(columnId, layout, items),
    [columnId, layout, items, registerColumnLayout],
  );

  return (
    <div
      data-side-column={columnId}
      className={props.className}
      style={{ ...sideColumnStyle(props), ...props.style }}
    >
      <SideItemRegistrationContext.Provider value={registerItemElement}>
        {props.children}
      </SideItemRegistrationContext.Provider>
    </div>
  );
}
