/** Membership subscription borrowed from the Page's side column controller. */
import { useCallback, useSyncExternalStore } from "react";
import type { SideColumnSnapshot } from "../../columns";
import type { SideColumnSnapshotSource } from "../../controller";

/**
 * Subscribes to membership without replacing the listener on ordinary renders.
 *
 * @param controller - Borrowed source of side columns whose snapshot is stable between notifications.
 * @returns The current ordered columns. React releases the listener on replacement or unmount.
 * @throws If the controller was destroyed before React could subscribe.
 */
export function useSideColumnSnapshots(
  controller: SideColumnSnapshotSource,
): readonly SideColumnSnapshot[] {
  const subscribe = useCallback(
    (listener: () => void) => controller.subscribe(listener),
    [controller],
  );
  const read = useCallback(() => controller.snapshot, [controller]);
  return useSyncExternalStore(subscribe, read, read);
}
