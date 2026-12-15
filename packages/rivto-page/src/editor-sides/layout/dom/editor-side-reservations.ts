/** Share overflow space between adjacent blocks and restore authored styles on teardown. */
import { blockBoundaryAfter } from "./block-boundary";
import {
  captureInlineStyle,
  restoreInlineStyle,
  setGeneratedCssPixels,
} from "./editor-side-inline-style";
import type { EditorSideMeasurement, EditorSidePosition } from "../types";
import type { TrackedInlineStyle } from "./types";

/** Original inline margin retained while the side layout owns extra space. */
type OriginalMargin = TrackedInlineStyle & {
  /** Computed margin before the layout added reserved space, in CSS pixels. */
  readonly computed: number;
};

/** Original block margins indexed by the edge where side cards reserve space. */
type EditorSideMargins = Record<"margin-top" | "margin-bottom", Map<HTMLElement, OriginalMargin>>;

/** Owns temporary block margins and overflow height for one mounted side layout. */
export class EditorSideReservations {
  private readonly margins: EditorSideMargins = {
    "margin-top": new Map(),
    "margin-bottom": new Map(),
  };
  private readonly originalMinHeight: TrackedInlineStyle;

  /**
   * Captures the boundary's authored minimum height before applying any layout reservations.
   *
   * @param container - Positioning boundary whose overflow height is owned until this layout is disposed.
   */
  constructor(private readonly container: HTMLElement) {
    this.originalMinHeight = captureInlineStyle(container.style, "min-height");
  }

  /**
   * Reserves block space for positioned components and retains room for overflow.
   *
   * Cards sharing a block reserve the greatest excess on each edge. Original block
   * margins are retained until cleanup, including while a mounted block needs no
   * extra space. The boundary reclaims its original minimum height when the
   * occupied bottom edge no longer requires a reservation.
   *
   * @param measurements - Mounted items in their column and anchor list order.
   * @param positions - Absolute offsets computed for the same set of mounted sides.
   * @returns Whether a block margin changed and another measurement is needed.
   */
  apply(
    measurements: readonly EditorSideMeasurement[],
    positions: Record<string, EditorSidePosition>,
  ): boolean {
    const requiredTop = new Map<HTMLElement, number>();
    const requiredBottom = new Map<HTMLElement, number>();
    const mountedBlocks = new Set<HTMLElement>();
    let reservedBottom = 0;

    for (const measured of measurements) {
      const { id, anchor: block, options, height, blockTop, blockBottom } = measured;
      mountedBlocks.add(block);
      // A host can stack cards below the page on narrow screens. Static items
      // already occupy space there and must not also expand their anchor rows.
      if (options.spacing === "reserve" && getComputedStyle(measured.item).position !== "static") {
        const itemTop = positions[id]!.top;
        const itemBottom = itemTop + height;
        // Cards on the same block share the space beyond each edge.
        requiredTop.set(block, Math.max(requiredTop.get(block) ?? 0, blockTop - itemTop));
        requiredBottom.set(
          block,
          Math.max(requiredBottom.get(block) ?? 0, itemBottom - blockBottom),
        );
        reservedBottom = Math.max(reservedBottom, itemBottom);
      }
    }
    shareBoundarySpace(requiredTop, requiredBottom, mountedBlocks);
    this.captureMargins("margin-top", requiredTop);
    this.captureMargins("margin-bottom", requiredBottom);
    const topChanged = this.applyMargins("margin-top", requiredTop, mountedBlocks);
    const bottomChanged = this.applyMargins("margin-bottom", requiredBottom, mountedBlocks);
    if (reservedBottom > 0) {
      setGeneratedCssPixels(
        this.container.style,
        "min-height",
        reservedBottom,
        this.originalMinHeight,
      );
    } else {
      restoreInlineStyle(this.container.style, "min-height", this.originalMinHeight);
    }
    return topChanged || bottomChanged;
  }

  /**
   * Restores the inline block margins and boundary minimum height saved by this Page occurrence.
   *
   * @returns Restores each touched block and the boundary to their previous inline values and priorities.
   */
  restore(): void {
    for (const property of ["margin-top", "margin-bottom"] as const) {
      for (const [block, original] of this.margins[property]) {
        restoreInlineStyle(block.style, property, original);
      }
    }
    restoreInlineStyle(this.container.style, "min-height", this.originalMinHeight);
  }

  /**
   * Reads authored margins before either edge writes a generated style.
   *
   * @param property - CSS property for the requested block edge.
   * @param required - Needed overflow by mounted margin owner.
   * @returns Saves each original inline value, priority and computed margin once.
   */
  private captureMargins(
    property: keyof EditorSideMargins,
    required: Map<HTMLElement, number>,
  ): void {
    const margins = this.margins[property];
    for (const [block, margin] of required) {
      if (margin > 0 && !margins.has(block)) {
        margins.set(block, {
          ...captureInlineStyle(block.style, property),
          computed: parseFloat(getComputedStyle(block).getPropertyValue(property)) || 0,
        });
      }
    }
  }

  /**
   * Applies reserved space while retaining and restoring each block's original margin.
   *
   * The active layout retains each original inline margin for restoration.
   *
   * @param property - CSS margin property for the edge being reserved.
   * @param required - Extra margin needed for each reserved side item.
   * @param mountedBlocks - Blocks whose side items remain mounted.
   * @returns Whether any inline block margin changed.
   */
  private applyMargins(
    property: keyof EditorSideMargins,
    required: Map<HTMLElement, number>,
    mountedBlocks: Set<HTMLElement>,
  ): boolean {
    const margins = this.margins[property];
    let changed = false;
    for (const [block, original] of margins) {
      const margin = required.get(block) ?? 0;
      if (margin > 0) {
        const value = original.computed + margin;
        if (setGeneratedCssPixels(block.style, property, value, original)) {
          changed = true;
        }
      } else if (restoreInlineStyle(block.style, property, original)) {
        changed = true;
      }
      if (!mountedBlocks.has(block)) {
        margins.delete(block);
      }
    }
    return changed;
  }
}

/**
 * Combines lower and upper demands that occupy a single visible gap.
 *
 * An inserted sibling changes adjacency on the next pass. The original items
 * stay attached to their own blocks even when a shared gap is reserved once.
 *
 * @param top - Upper overflow per anchor, consumed when the preceding shell owns the gap.
 * @param bottom - Lower overflow per anchor, merged onto the outermost boundary owner.
 * @param mounted - Active block shells, extended with ancestor margin owners.
 * @returns Updates both maps to charge only the largest reservation at each boundary.
 */
function shareBoundarySpace(
  top: Map<HTMLElement, number>,
  bottom: Map<HTMLElement, number>,
  mounted: Set<HTMLElement>,
): void {
  for (const [block, margin] of bottom) {
    if (margin <= 0) {
      continue;
    }
    const { after, before } = blockBoundaryAfter(block);
    mounted.add(after);
    if (after !== block) {
      bottom.delete(block);
    }
    const shared = before ? (top.get(before) ?? 0) : 0;
    bottom.set(after, Math.max(bottom.get(after) ?? 0, margin, shared));
    if (before) {
      top.delete(before);
    }
  }
}
