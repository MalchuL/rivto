/** Shared vertical insertion space between adjacent visible block subtrees. */
import { BLOCK_EDITOR_CLASSES } from "../../../../presentation/block-editor-classes";

/**
 * Describes the space below a document block where side items may need room.
 * The two elements are named for where the gap falls in reading order.
 *
 * For example, if block A has a note below it and block B has one above it,
 * both notes use the same gap. The layout can reserve that space once.
 *
 * ```text
 * ┌─ Block A ───┐
 * └─────────────┘  blockAbove (space below A)
 *      gap
 * ┌─────────────┐  blockBelow (space above B)
 * └─ Block B ───┘
 * ```
 */
interface BlockGap {
  /** Element above the gap that receives the bottom margin. For a final nested child this can be its parent. */
  readonly blockAbove: HTMLElement;
  /** Element below the gap, absent at the end of a list or when the next sibling is outside the rendered range. */
  readonly blockBelow?: HTMLElement;
}

/**
 * Finds the block that should receive extra space below a side item and the
 * next block that could use that space. The item stays attached to its original block.
 *
 * The final outline child and its parent end together. Owning the margin on
 * the outer shell avoids growing the parent's measured height on every pass.
 * Root wrappers can skip unmounted items, so only consecutive indices share
 * space. Horizontal and grid children do not define vertical sibling gaps.
 *
 * @param blockShell - Mounted Page block whose bottom edge needs extra room.
 * @returns A margin owner and the adjacent shell that can share this reservation.
 */
export function getBlockGapAfter(blockShell: HTMLElement): BlockGap {
  let blockAbove = blockShell;
  let parentElement = blockAbove.parentElement;
  while (
    parentElement?.classList.contains(BLOCK_EDITOR_CLASSES.outline) &&
    !blockAbove.nextElementSibling
  ) {
    const parentBlock = parentElement.closest<HTMLElement>("[data-block-id]");
    if (!parentBlock || parentBlock.dataset.blockId === blockAbove.dataset.blockId) {
      break;
    }
    blockAbove = parentBlock;
    parentElement = blockAbove.parentElement;
  }
  const virtualRoot = blockAbove.closest<HTMLElement>("[data-virtual-block-id]");
  if (virtualRoot && virtualRoot.dataset.virtualBlockId === blockAbove.dataset.blockId) {
    const nextVirtualRoot = virtualRoot.parentElement?.nextElementSibling?.firstElementChild;
    if (
      nextVirtualRoot &&
      Number(nextVirtualRoot.getAttribute("data-index")) === Number(virtualRoot.dataset.index) + 1
    ) {
      const blockBelow = nextVirtualRoot.querySelector<HTMLElement>("[data-block-id]");
      if (
        blockBelow &&
        blockBelow.dataset.blockId === nextVirtualRoot.getAttribute("data-virtual-block-id")
      ) {
        return { blockAbove, blockBelow };
      }
    }
    return { blockAbove };
  }
  const nextBlock = blockAbove.nextElementSibling;
  const dropAxis = parentElement?.dataset.blockDropAxis;
  if (
    (!dropAxis || dropAxis === "vertical") &&
    nextBlock instanceof blockShell.ownerDocument.defaultView!.HTMLElement &&
    nextBlock.dataset.blockId
  ) {
    return { blockAbove, blockBelow: nextBlock };
  }
  return { blockAbove };
}
