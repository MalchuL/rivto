/** Merge host-owned ordered IDs with temporary React nodes in one Page occurrence. */
import type { ReactNode } from "react";
import type { SideColumnData, SideNode } from "../nodes/side-node-store";

/** Only persistent references have a type. Temporary content never enters the store. */
export type SideEntry =
  Pick<SideNode, "id" | "type"> | { readonly id: string; readonly content: ReactNode };

/**
 * Retains temporary items before their next surviving persistent sibling on remote edits.
 *
 * Walking backwards identifies the following sibling even if the previous one was
 * deleted. Items with no surviving successor remain at the end of their anchor.
 *
 * @param groups - Previous mixed lists updated in place for this Page only.
 * @param column - Authoritative order and renderer names from the host.
 * @returns Replaces persistent entries while preserving local nodes and their identities.
 */
export function mergeColumnItems(groups: Map<string, SideEntry[]>, column: SideColumnData): void {
  for (const anchor of new Set([...groups.keys(), ...column.blocks.keys()])) {
    const stored = column.blocks.get(anchor) ?? [];
    const previous = groups.get(anchor) ?? [];
    const storedIds = new Set(stored.map(({ id }) => id));
    const temporaryBefore = new Map<string | undefined, SideEntry[]>();
    let nextStoredId: string | undefined;
    for (let index = previous.length - 1; index >= 0; index--) {
      const entry = previous[index]!;
      if ("type" in entry) {
        if (storedIds.has(entry.id)) {
          nextStoredId = entry.id;
        }
      } else {
        const bucket = temporaryBefore.get(nextStoredId) ?? [];
        bucket.push(entry);
        temporaryBefore.set(nextStoredId, bucket);
      }
    }
    const items: SideEntry[] = [];
    for (const ref of stored) {
      items.push(...(temporaryBefore.get(ref.id) ?? []).reverse(), ref);
    }
    items.push(...(temporaryBefore.get(undefined) ?? []).reverse());
    if (items.length) {
      groups.set(anchor, items);
    } else {
      groups.delete(anchor);
    }
  }
}
