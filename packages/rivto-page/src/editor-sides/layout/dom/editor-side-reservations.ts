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
   * @param measurements - Mounted editor sides in visual anchor order.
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
      const { id, anchor: block, reservation, height } = measured;
      mountedBlocks.add(block);
      if (reservation) {
        const { top, bottom } = reservation;
        const itemTop = positions[id]!.top;
        const itemBottom = itemTop + height;
        // Cards on the same block share the space beyond each edge.
        requiredTop.set(block, Math.max(requiredTop.get(block) ?? 0, top - itemTop));
        requiredBottom.set(block, Math.max(requiredBottom.get(block) ?? 0, itemBottom - bottom));
        reservedBottom = Math.max(reservedBottom, itemBottom);
      }
    }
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
    for (const block of new Set([...margins.keys(), ...required.keys()])) {
      let original = margins.get(block);
      if (!original) {
        original = {
          ...captureInlineStyle(block.style, property),
          computed: parseFloat(getComputedStyle(block).getPropertyValue(property)) || 0,
        };
        margins.set(block, original);
      }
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
