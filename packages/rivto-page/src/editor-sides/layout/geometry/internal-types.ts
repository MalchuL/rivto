/** Intermediate stacks shared by column alignment and collision resolution. */
import type { BlockAnchorMeasurement, SideColumnItemMeasurement } from "./types";

/**
 * Represents all side items attached to one document block in one column.
 * The column moves them together as a stack, keeping their order and gaps.
 *
 * ```text
 * Document             Side column
 *
 * ┌──────────────┐     ┌──────────────┐ ─┐
 * │ Block A      │     │ Comment      │  │
 * └──────────────┘     └──────────────┘  │
 *                             ↕ gap      │ SideItemStack A
 *                      ┌──────────────┐  │
 *                      │ Button       │  │
 *                      └──────────────┘ ─┘
 *
 * ┌──────────────┐     ┌──────────────┐ ─┐
 * │ Block B      │     │ Note         │  │ SideItemStack B
 * └──────────────┘     └──────────────┘ ─┘
 * ```
 *
 * For example, a 30px comment and a 50px button with an 8px gap occupy 88px.
 * To center them beside the block, align the middle of those 88px with the
 * middle of the block's row.
 */
export type SideItemStack = {
  /** ID and vertical bounds of the document block that all items in this stack follow. */
  readonly anchor: BlockAnchorMeasurement;
  /** Measurements in the order chosen for this block, even when other stacks may overlap it. */
  readonly items: SideColumnItemMeasurement[];
  /** Total height in CSS pixels, including gaps between items and excluding space outside the stack. */
  height: number;
};
