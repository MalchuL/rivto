/** Horizontal CSS for a column pinned to the Page container. */
import type { CSSProperties } from "react";
import type { SideColumnOptions } from "../../columns";

/**
 * Pins the edge facing the Page while the column expands away from it.
 *
 * Percentage insets and widths use the layout container. The center translation
 * uses half the column's own width, so its midpoint stays fixed as it resizes.
 * Fills missing settings and rejects invalid geometry before React writes CSS.
 * Widths accept positive CSS pixels or a positive decimal percentage, which
 * can exceed 100% of the Page width.
 *
 * @param options - Placement, width and signed offset for one mounted column.
 * @param options.position - Physical edge or center. Defaults to "right".
 * @param options.offset - Signed distance in CSS pixels. Defaults to zero.
 * @param options.width - Pixel count or percentage. Defaults to 280px.
 * @returns Inline CSS for an absolutely positioned column inside the Page wrapper.
 * @throws RangeError for malformed lengths, nonfinite offsets or unknown positions.
 */
export function sideColumnStyle({
  position = "right",
  offset = 0,
  width = 280,
}: SideColumnOptions): CSSProperties {
  const size = typeof width === "string" ? parseFloat(width) : width;
  if (
    !Number.isFinite(size) ||
    size <= 0 ||
    (typeof width === "string" && !/^(?:\d+|\d*\.\d+)%$/.test(width))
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
  if (position === "right") {
    return { left: "100%", marginLeft: offset, width };
  }
  throw new RangeError("Invalid column position");
}
