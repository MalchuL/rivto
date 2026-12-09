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

/** Original row margins indexed by the edge where side cards reserve space. */
type EditorSideMargins = Record<"margin-top" | "margin-bottom", Map<HTMLElement, OriginalMargin>>;

/** Owns temporary row margins and overflow height for one mounted side layout. */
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
   * Reserves row space for positioned components and retains room for overflow.
   *
   * Cards sharing a row reserve the greatest excess on each edge. Original row
   * margins are retained until cleanup, including while a mounted row needs no
   * extra space. The boundary reclaims its original minimum height when the
   * occupied bottom edge no longer requires a reservation.
   *
   * @param measurements - Mounted editor sides in visual anchor order.
   * @param positions - Absolute offsets computed for the same set of mounted sides.
   * @returns Whether a row margin changed and another measurement is needed.
   */
  apply(
    measurements: readonly EditorSideMeasurement[],
    positions: Record<string, EditorSidePosition>,
  ): boolean {
    const requiredTop = new Map<HTMLElement, number>();
    const requiredBottom = new Map<HTMLElement, number>();
    const mountedRows = new Set<HTMLElement>();
    let reservedBottom = 0;

    for (const measured of measurements) {
      const { id, spacing, row, top, bottom, height } = measured;
      mountedRows.add(row);
      if (spacing === "reserve") {
        const itemTop = positions[id]!.top;
        const itemBottom = itemTop + height;
        // Cards on the same row share the space beyond each edge.
        requiredTop.set(row, Math.max(requiredTop.get(row) ?? 0, top - itemTop));
        requiredBottom.set(row, Math.max(requiredBottom.get(row) ?? 0, itemBottom - bottom));
        reservedBottom = Math.max(reservedBottom, itemBottom);
      }
    }
    const topChanged = this.applyMargins("margin-top", requiredTop, mountedRows);
    const bottomChanged = this.applyMargins("margin-bottom", requiredBottom, mountedRows);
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
   * Restores the inline row margins and boundary minimum height saved by this Page occurrence.
   *
   * @returns Restores each touched row and the boundary to their previous inline values and priorities.
   */
  restore(): void {
    for (const property of ["margin-top", "margin-bottom"] as const) {
      for (const [row, original] of this.margins[property]) {
        restoreInlineStyle(row.style, property, original);
      }
    }
    restoreInlineStyle(this.container.style, "min-height", this.originalMinHeight);
  }

  /**
   * Applies reserved space while retaining and restoring each row's original margin.
   *
   * The active layout retains each original inline margin for restoration.
   *
   * @param property - CSS margin property for the edge being reserved.
   * @param required - Extra margin needed for each reserved side item.
   * @param mountedRows - Rows whose side items remain mounted.
   * @returns Whether any inline row margin changed.
   */
  private applyMargins(
    property: keyof EditorSideMargins,
    required: Map<HTMLElement, number>,
    mountedRows: Set<HTMLElement>,
  ): boolean {
    const margins = this.margins[property];
    let changed = false;
    for (const row of new Set([...margins.keys(), ...required.keys()])) {
      let original = margins.get(row);
      if (!original) {
        original = {
          ...captureInlineStyle(row.style, property),
          computed: parseFloat(getComputedStyle(row).getPropertyValue(property)) || 0,
        };
        margins.set(row, original);
      }
      const margin = required.get(row) ?? 0;
      if (margin > 0) {
        const value = original.computed + margin;
        if (setGeneratedCssPixels(row.style, property, value, original)) {
          changed = true;
        }
      } else if (restoreInlineStyle(row.style, property, original)) {
        changed = true;
      }
      if (!mountedRows.has(row)) {
        margins.delete(row);
      }
    }
    return changed;
  }
}
