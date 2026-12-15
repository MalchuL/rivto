/** Horizontal Page offsets and widths for the default and custom column wrappers. */
import type { CSSProperties } from "react";

/**
 * Pins a column to the Page boundary using native percentage insets and pixel margins.
 *
 * The facing edge stays fixed when the available viewport space limits a card.
 * Centered columns use their own width for the half-width translation.
 *
 * @param position - Physical edge or horizontal center of the layout container.
 * @param width - Positive CSS pixels or percentage of the container. Defaults to 280 pixels.
 * @param offset - CSS pixels outward from either edge or rightward from center. Defaults to zero.
 * @returns Inline styles for SideColumn, composable with host styles.
 * @throws For a non-finite offset or an invalid width.
 */
export function sideColumnStyle(
  position: "left" | "center" | "right",
  width: number | `${number}%` = 280,
  offset = 0,
): CSSProperties {
  const size = typeof width === "number" ? width : parseFloat(width);
  if (
    !Number.isFinite(size) ||
    size <= 0 ||
    (typeof width === "string" && !/^\d*\.?\d+%$/.test(width))
  ) {
    throw new RangeError("Column width must be a positive number of CSS pixels or percentage");
  }
  if (!Number.isFinite(offset)) {
    throw new RangeError("Column offset must be finite");
  }
  if (position === "left") {
    return { right: "100%", marginRight: offset, width };
  }
  if (position === "center") {
    return { left: "50%", marginLeft: offset, translate: "-50% 0", width };
  }
  return { left: "100%", marginLeft: offset, width };
}
