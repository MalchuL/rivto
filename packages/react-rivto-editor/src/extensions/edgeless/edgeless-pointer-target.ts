import type { EdgelessSelectionRuntime } from "../built-ins/selection/edgeless-runtime";

/**
 * Transfers selection from card content to the canvas on a plain card press.
 *
 * A mixed selection can already include the card. Even when the element IDs
 * stay the same, release structural coverage and the browser's text range.
 *
 * @param root - Mounted canvas whose document owns the native range.
 * @param selection - Panel-local canvas selection writer.
 * @param items - Resolved canvas targets, including any group retained for a drag.
 * @returns The canvas targets remain selected without block or text coverage.
 */
export function selectCardFrame(
  root: HTMLElement,
  selection: Pick<EdgelessSelectionRuntime, "set">,
  items: readonly string[],
): void {
  root.ownerDocument.getSelection()?.removeAllRanges();
  selection.set(items, { clearBlocks: true });
}

/**
 * Computes the canvas selection after a pointer press on an object.
 *
 * The first plain press on a grouped child selects its group. A later press
 * can reach the child. A plain press within the selection preserves all its
 * members for dragging. The configured toggle modifier toggles the hit child. The caller owns
 * focus and decides whether the press may start a drag or stays with a control.
 *
 * @param elementId - Object directly under the pointer.
 * @param current - Selected IDs before the press.
 * @param togglesSelection - Whether the configured selection modifier matched.
 * @param getParentId - Looks up a selectable parent within the receiving panel.
 * @returns The resolved target, its original hit's parent, and the next selection.
 * An unchanged selection retains the input array so callers can skip the write.
 */
export function resolveEdgelessPointerSelection(
  elementId: string,
  current: readonly string[],
  togglesSelection: boolean,
  getParentId: (id: string) => string | undefined,
) {
  const parentId = getParentId(elementId);
  const selectedId = current.length === 1 ? current[0] : undefined;
  let id = elementId;
  if (parentId && !togglesSelection && selectedId !== elementId && selectedId !== parentId) {
    // A selected sibling has already opened the group. Otherwise the first press selects its shell.
    if (!selectedId || getParentId(selectedId) !== parentId) {
      id = parentId;
    }
  }
  const selected = current.includes(id);
  let items = current;
  if (togglesSelection) {
    items = selected ? current.filter((item) => item !== id) : [...current, id];
  } else if (!selected) {
    items = [id];
  }
  return { id, parentId, items };
}
