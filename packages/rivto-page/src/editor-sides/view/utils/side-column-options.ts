/** Vertical rules for the column rendered by the host or the default view. */
import type { SideColumnLayout } from "../../layout";

/**
 * Rejects invalid stack settings before React registers the column with the
 * observer. Each mounted view supplies its own rules, including empty columns
 * waiting for their first side item. Column IDs such as "constructor" have
 * no special meaning because the observer reads these rules from a Map.
 *
 * @param layout - Rules for this column with the view's vertical defaults applied.
 * @param layout.gap - Distance in CSS pixels between neighboring items or "auto" for the theme's block gap.
 * @param layout.alignment - Placement of the stack relative to the block.
 * @param layout.overlap - How neighboring stacks resolve collisions.
 * @param layout.spacing - Whether to reserve extra margin around the block.
 * @returns Leaves the supplied layout unchanged when all rules are valid.
 * @throws RangeError for negative or nonfinite gaps or unknown placement policies.
 */
export function validateSideColumnLayout({
  gap,
  alignment,
  overlap,
  spacing,
}: SideColumnLayout): void {
  if (gap !== "auto" && (!Number.isFinite(gap) || gap < 0)) {
    throw new RangeError('Column gap must be "auto" or a finite nonnegative number');
  }
  if (!["before", "top", "center", "bottom", "after"].includes(alignment)) {
    throw new RangeError("Invalid column alignment");
  }
  if (!["allow", "down", "uniform"].includes(overlap)) {
    throw new RangeError("Invalid column overlap");
  }
  if (spacing !== "flow" && spacing !== "reserve") {
    throw new RangeError("Invalid column spacing");
  }
}
