/** Read-only access to the side columns owned by one Page controller. */
import type { SideColumnSnapshot } from "../columns";

/**
 * Lets EditorSides read the ordered columns and subscribe while the view is mounted.
 * The host passes its SideColumnsController directly and retains ownership of it.
 */
export interface SideColumnSnapshotSource {
  /** Ordered columns and items. Reuse the array until membership or order changes. */
  readonly snapshot: readonly SideColumnSnapshot[];
  /**
   * Observes changes to the column list and the ordered items inside each column.
   *
   * @param listener - Called after a new snapshot becomes available, including on disposal.
   * @returns A disposer for this listener alone. The host retains the controller.
   * @throws If the host already destroyed the controller.
   */
  subscribe(listener: () => void): () => void;
}
