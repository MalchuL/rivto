/** Read-only access to the side columns owned by one Page controller. */
import type { SideColumnSnapshot } from "../columns";

/** Read access borrowed by EditorSides for the lifetime of a mounted Page view. */
export interface SideLayoutSource {
  /** Ordered columns and items. Reuse the array until membership or order changes. */
  readonly snapshot: readonly SideColumnSnapshot[];
  /**
   * Observes changes to the column list and the ordered items inside each column.
   *
   * @param listener - Called after a new snapshot becomes available, including on disposal.
   * @returns A disposer for this listener alone. The host retains the layout.
   * @throws If the host already destroyed the layout.
   */
  subscribe(listener: () => void): () => void;
}
