/** Shared class contributions used by canvas pointer selection and transforms. */

/** Parameters owned by the Edgeless pointer interaction. */
export interface EdgelessSharedParameters {
  /** One nonempty DOM class token as it appears in a class attribute. */
  "edgeless.controlClass": string;
}

/**
 * Checks whether a pointer hit belongs to a contributed canvas control.
 *
 * Matches exact DOM class tokens, including tokens that would need escaping in a
 * CSS selector. Malformed strings cannot match multiple tokens or change the search.
 *
 * @param root - Receiving canvas viewport; ancestors outside it are excluded.
 * @param target - Native event target within the viewport.
 * @param classes - Current editor-local control class contributions.
 * @returns True if the target or one of its ancestors up to the viewport has the class.
 */
export function isEdgelessControlClass(
  root: HTMLElement,
  target: Element,
  classes: readonly string[],
): boolean {
  if (!classes.length || !root.contains(target)) {
    return false;
  }
  let element: Element | null = target;
  while (element) {
    const { classList } = element;
    if (classes.some((token) => typeof token === "string" && classList.contains(token))) {
      return true;
    }
    if (element === root) {
      break;
    }
    element = element.parentElement;
  }
  return false;
}
