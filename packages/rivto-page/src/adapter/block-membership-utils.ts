/** Shared membership and deletion checks for Page-local state tied to document blocks. */
import type { BlockEditorBlocks } from "./types";

/**
 * Reads adapter membership without projecting a node when supported.
 *
 * @param blocks - Block source borrowed from the current Page adapter.
 * @param id - Candidate block identity in the adapter's readable scope.
 * @returns Whether the block is available to this editor, regardless of DOM attachment.
 * @throws Propagates host read failures.
 */
export function hasBlock(blocks: BlockEditorBlocks, id: string): boolean {
  return blocks.hasBlock?.(id) ?? blocks.getBlockNode(id) !== undefined;
}

/**
 * Observes a block's lifetime independently of the visible row list.
 *
 * Hosts with a dedicated removal event can retain state across scope changes.
 * Other hosts report loss of access through their addressed node subscription.
 *
 * @param blocks - Page adapter that owns the block records.
 * @param id - Existing block to watch, even when its row is unmounted.
 * @param onRemove - Releases local state when the block disappears.
 * @returns The host disposer for this one block.
 * @throws Propagates host subscription failures.
 */
export function subscribeBlockRemoval(
  blocks: BlockEditorBlocks,
  id: string,
  onRemove: () => void,
): () => void {
  // A dedicated removal event preserves state when a block moves outside the Page scope.
  if (blocks.subscribeBlockRemoval) {
    return blocks.subscribeBlockRemoval(id, onRemove);
  }
  // Without that event, recheck access after each node change. This adapter cannot
  // distinguish deletion from a move that makes the block inaccessible.
  return blocks.subscribeBlockNode(id, () => {
    if (!hasBlock(blocks, id)) {
      onRemove();
    }
  });
}
