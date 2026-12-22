import { useLayoutEffect, useState } from "react";

/** Each card can remove only its own temporary item from the panel. */
export type SideCardProps = {
  /**
   * Detaches this card without deleting the anchored block.
   *
   * @returns Releases the side item and its mounted content.
   */
  readonly onRemove: () => void;
};

/**
 * Retains a committed field while Edgeless replaces the Page subtree.
 *
 * A side item owns its data for the lifetime of the card. Only one mounted
 * view edits a field at a time. Removing the item releases the data with it.
 *
 * @param card - Data allocated once when the item is added to the column.
 * @param key - Field to restore when the Page view mounts again.
 * @returns The current value and its React state setter.
 */
export function useCardField<T extends object, K extends keyof T>(card: T, key: K) {
  const [value, setValue] = useState(() => card[key]);
  useLayoutEffect(() => {
    card[key] = value;
  }, [card, key, value]);
  return [value, setValue] as const;
}
