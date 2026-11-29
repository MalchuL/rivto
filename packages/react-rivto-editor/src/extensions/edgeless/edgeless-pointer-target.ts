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
