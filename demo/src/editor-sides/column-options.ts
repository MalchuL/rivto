import { createElement } from "react";
import { SideColumn, sideColumnStyle, type SideColumnViewProps } from "@chulane/rivto-page";

/**
 * Renders an edge or centered column in the demo and its browser fixtures.
 *
 * @param position - Physical reference line of the Page.
 * @param width - CSS pixels or percentage of the Page, defaulting to 280 pixels.
 * @param offset - Outward distance or signed center displacement in CSS pixels.
 * @param props - Vertical policy and optional wrapper attributes.
 * @returns A column whose children remain bound to the current layout.
 * @throws If the requested width or offset is invalid.
 */
export function renderSideColumn(
  position: "left" | "right" | "center",
  width: number | `${number}%` = 280,
  offset = 0,
  props?: SideColumnViewProps,
) {
  return createElement(SideColumn, { ...props, style: sideColumnStyle(position, width, offset) });
}

/** Shared discussion renderer and the demo's other named note locations. */
export const demoColumns = {
  "left-notes": () => renderSideColumn("left", 220, 0, { spacing: "flow" }),
  right: () => renderSideColumn("right", 220, 0, { alignment: "top" }),
  left: () => renderSideColumn("left", 220),
  after: () => renderSideColumn("center", "100%", 0, { alignment: "after" }),
  overlay: () => renderSideColumn("center", "100%", 0, { alignment: "after", spacing: "flow" }),
};

/** Stable column keys chosen by the demo when inserting editable notes. */
export type NoteColumnId = keyof typeof demoColumns;
