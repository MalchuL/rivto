/** Membership subscription borrowed from the Page's layout controller. */
import { useCallback, useSyncExternalStore } from "react";
import type { SideColumnSnapshot } from "../../columns";
import type { SideLayoutSource } from "../../controller";

/**
 * Subscribes to membership without replacing the listener on ordinary renders.
 *
 * @param controller - Borrowed Page layout whose snapshot is stable between notifications.
 * @returns The current ordered columns. React releases the listener on replacement or unmount.
 * @throws If the controller was destroyed before React could subscribe.
 */
export function useSideColumnSnapshots(
  controller: SideLayoutSource,
): readonly SideColumnSnapshot[] {
  const subscribe = useCallback(
    (listener: () => void) => controller.subscribe(listener),
    [controller],
  );
  const read = useCallback(() => controller.snapshot, [controller]);
  return useSyncExternalStore(subscribe, read, read);
}
