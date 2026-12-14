/** Shared vertical insertion space between adjacent visible block subtrees. */
import { BLOCK_EDITOR_CLASSES } from "../../../presentation/block-editor-classes";

/** Physical margin owner and the next visible shell that can request the same gap. */
interface BlockBoundary {
  /** Last shell ending on the boundary, including ancestors of a final outline child. */
  readonly after: HTMLElement;
  /** Following sibling, omitted at the end of a list or across a virtualized gap. */
  readonly before?: HTMLElement;
}

/**
 * Resolves the lower edge of a visible subtree without changing the item's anchor.
 *
 * The final outline child and its parent end together. Owning the margin on
 * the outer shell avoids growing the parent's measured height on every pass.
 * Root wrappers can skip unmounted items, so only consecutive indices share
 * space. Horizontal and grid children do not define vertical sibling gaps.
 *
 * @param anchor - Mounted Page block whose bottom edge needs extra room.
 * @returns A margin owner and the adjacent shell that can share this reservation.
 */
export function blockBoundaryAfter(anchor: HTMLElement): BlockBoundary {
  let after = anchor;
  let host = after.parentElement;
  while (host?.classList.contains(BLOCK_EDITOR_CLASSES.outline) && !after.nextElementSibling) {
    const parent = host.closest<HTMLElement>("[data-block-id]");
    if (!parent || parent.dataset.blockId === after.dataset.blockId) {
      break;
    }
    after = parent;
    host = after.parentElement;
  }
  const root = after.closest<HTMLElement>("[data-virtual-block-id]");
  if (root && root.dataset.virtualBlockId === after.dataset.blockId) {
    const next = root.parentElement?.nextElementSibling?.firstElementChild;
    if (next && Number(next.getAttribute("data-index")) === Number(root.dataset.index) + 1) {
      const before = next.querySelector<HTMLElement>("[data-block-id]");
      if (before && before.dataset.blockId === next.getAttribute("data-virtual-block-id")) {
        return { after, before };
      }
    }
    return { after };
  }
  const next = after.nextElementSibling;
  const axis = host?.dataset.blockDropAxis;
  if (
    (!axis || axis === "vertical") &&
    next instanceof anchor.ownerDocument.defaultView!.HTMLElement &&
    next.dataset.blockId
  ) {
    return { after, before: next };
  }
  return { after };
}
