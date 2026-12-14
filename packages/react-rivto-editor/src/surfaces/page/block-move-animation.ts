import type { BlockEditorApi } from "@chulane/rivto-page";
import { BLOCK_ID_SELECTOR, UI_TRANSITION_DURATION } from "../../constants";

/** Addressed mounted-region lookup borrowed from a Page occurrence. */
type BlockMoveRegions = Pick<BlockEditorApi["regions"], "get">;

/** Viewport position and unscaled border-box size retained for one mounted block. */
interface BlockMovePosition {
  readonly id: string;
  readonly left: number;
  readonly top: number;
  /** Border-box width in unscaled CSS pixels. */
  readonly width: number;
  /** Border-box height in unscaled CSS pixels. */
  readonly height: number;
}

/** Identifies effects owned by the block shell so unrelated transitions keep running. */
const MOVE_ID = "rivto-block-move";
/** Horizontal rebound of indented blocks, in CSS pixels. */
const JIGGLE_DISTANCE_PX = 3;
/** Initial horizontal offset for dropped blocks, in CSS pixels. */
const DROP_OFFSET_PX = 6;
/** Duration of the drop feedback, in seconds. */
const DROP_DURATION = 0.15;

/**
 * Moves mounted dropped blocks right past their committed position and settles them back.
 *
 * @param destination - Receiving Page root.
 * @param regions - Addressed regions owned by the receiving Page.
 * @param ids - Dropped block identities; unmounted blocks are ignored.
 * @param isCurrent - Checks whether the drag attachments are still current.
 * @returns Schedules destination animation when a window exists and reduced motion is not requested.
 */
export function animateDroppedBlocks(
  destination: HTMLElement,
  regions: BlockMoveRegions,
  ids: readonly string[],
  isCurrent: () => boolean,
): void {
  const view = destination.ownerDocument.defaultView;
  if (!view || view.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
    return;
  }
  view.requestAnimationFrame(() => {
    if (!destination.isConnected || !isCurrent()) {
      return;
    }
    const selected = new Set(ids);
    for (const id of ids) {
      const block = regions.get(id, "shell", destination);
      if (!block || hasSelectedAncestor(block, selected, destination)) {
        continue;
      }
      cancelBlockMoves(block.getAnimations());
      if (view.getComputedStyle(block).transform === "none") {
        playRebound(
          block,
          [
            `translateX(-${DROP_OFFSET_PX}px)`,
            "translateX(0px)",
            `translateX(${JIGGLE_DISTANCE_PX}px)`,
            "translateX(0px)",
          ],
          DROP_DURATION,
        );
      }
    }
  });
}

/**
 * Captures mounted source blocks before a structural move.
 *
 * A previous transition is sampled before cancellation so a rapid subsequent move
 * begins at its current visual position. Detached roots and reduced-motion
 * preferences skip movement without delaying the underlying command.
 *
 * @param root - Source Page occurrence containing the moved blocks.
 * @param regions - Addressed region lookup owned by the source Page.
 * @param ids - Moved block IDs; unmounted blocks are ignored.
 * @param grouped - Whether this move represents a multiple-block selection, including unmounted or nested members.
 * @returns A callback that schedules matching blocks in this occurrence, or undefined when the root or blocks are unmounted or motion is reduced.
 */
export function captureBlockMove(
  root: HTMLElement,
  regions: BlockMoveRegions,
  ids: readonly string[],
  grouped = false,
): (() => void) | undefined {
  if (!root.isConnected || !ids.length) {
    return;
  }
  const view = root.ownerDocument.defaultView;
  if (!view || view.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
    return;
  }
  const positions = readBlockPositions(root, regions, ids);
  if (!positions.length) {
    return;
  }
  return () => {
    view.requestAnimationFrame(() => {
      if (!root.isConnected) {
        return;
      }
      const targets = positions.flatMap((position) => {
        const block = regions.get(position.id, "shell", root);
        if (!block) {
          return [];
        }
        cancelBlockMoves(block.getAnimations());
        return view.getComputedStyle(block).transform === "none" ? [{ block, position }] : [];
      });
      animateMovedBlocks(targets, grouped);
    });
  };
}

/** A mounted destination and its geometry before the command reparented it. */
interface BlockMoveTarget {
  readonly block: HTMLElement;
  readonly position: BlockMovePosition;
}

/**
 * Moves mounted destination blocks from their captured viewport positions.
 *
 * Every effect starts in the same frame on the document timeline. A multi-block
 * move shares a horizontal rebound, while each captured offset preserves geometry
 * when blocks had different positions before reparenting. The DOM remains
 * React-owned. Single blocks retain their natural size throughout the move.
 *
 * @param targets - Mounted destinations without an existing host transform.
 * @param grouped - Whether to retain source sizes until the whole selection settles.
 * @returns Starts the eligible transitions, releasing sizes immediately if no block moved.
 * @throws If the browser fails to start an effect, after cancelling this move's effects.
 */
function animateMovedBlocks(targets: readonly BlockMoveTarget[], grouped: boolean): void {
  const effects: Animation[] = [];
  try {
    if (grouped) {
      for (const { block, position } of targets) {
        effects.push(holdBlockSize(block, position));
      }
    }
    // Apply every size before reading destination positions, so each measurement
    // sees its siblings' retained dimensions instead of intermediate layout.
    const moves = targets.flatMap(({ block, position }) => {
      const rect = block.getBoundingClientRect();
      const scale = (block.offsetWidth ? rect.width / block.offsetWidth : 1) || 1;
      const x = (position.left - rect.left) / scale;
      const y = (position.top - rect.top) / scale;
      return Math.abs(x) < 1 && Math.abs(y) < 1 ? [] : [{ block, x, y }];
    });
    if (!moves.length) {
      effects.forEach((effect) => effect.cancel());
      return;
    }
    const rebound = moves[0]!.x < 0 ? -JIGGLE_DISTANCE_PX : JIGGLE_DISTANCE_PX;
    for (const { block, x, y } of moves) {
      effects.push(
        playRebound(
          block,
          [
            `translate(${x}px, ${y}px)`,
            "translate(0px, 0px)",
            `translate(${rebound}px, 0px)`,
            "translate(0px, 0px)",
          ],
          UI_TRANSITION_DURATION,
        ),
      );
    }
  } catch (error) {
    effects.forEach((effect) => effect.cancel());
    throw error;
  }
}

/**
 * Retains a shell's pre-move border box while deferred layout settles.
 *
 * Identical keyframes hold the size without interpolating it. The browser
 * releases the override on completion or cancellation, so the latest host
 * declarations and their priorities remain intact even if React updated them.
 *
 * @param block - Mounted destination shell, still owned by React.
 * @param position - Original border-box dimensions in unscaled CSS pixels.
 * @returns The temporary size effect on the same timeline as the transform.
 */
function holdBlockSize(block: HTMLElement, position: BlockMovePosition): Animation {
  const size = {
    width: `${position.width}px`,
    height: `${position.height}px`,
    boxSizing: "border-box",
  };
  return block.animate([size, size], { id: MOVE_ID, duration: UI_TRANSITION_DURATION * 1000 });
}

/**
 * Plays a translation and a short horizontal rebound on the shell itself.
 *
 * The effect has no forwards fill and never commits inline styles. Completion
 * and interruption reveal the live transform without a queued restoration write.
 *
 * @param block - Mounted shell whose existing transform is neutral.
 * @param transform - Start, destination, horizontal rebound and resting transform.
 * @param duration - Complete transition time in seconds.
 * @returns The browser-owned transform effect for this shell.
 */
function playRebound(block: HTMLElement, transform: string[], duration: number): Animation {
  return block.animate(
    { transform, offset: [0, 0.6, 0.8, 1], easing: "cubic-bezier(0.23, 1, 0.32, 1)" },
    { id: MOVE_ID, duration: duration * 1000 },
  );
}

/**
 * Stops movement effects on the sampled shells before their next move.
 *
 * The source geometry has already been sampled. Looking up effects on the
 * shell also covers another command scheduled for the same frame, without
 * retaining the shell or its animation controls in a shared registry.
 *
 * @param animations - Live effects on the source or destination shells.
 * @returns Only block movement effects are cancelled. Selection and host animations continue.
 */
function cancelBlockMoves(animations: Animation[]): void {
  for (const animation of animations) {
    if (animation.id === MOVE_ID) {
      animation.cancel();
    }
  }
}

/**
 * Samples the viewport positions and unscaled border-box sizes of mounted blocks.
 *
 * React can replace the source shells during the command. Stop their effects
 * only after measuring the entire group so releasing the first shell's fixed
 * size cannot shift later shells before their positions have been read.
 *
 * @param root - Source occurrence to inspect.
 * @param regions - Addressed source region lookup.
 * @param ids - Block identities being moved.
 * @returns Current viewport positions and dimensions for mounted blocks, with prior moves stopped.
 */
function readBlockPositions(
  root: HTMLElement,
  regions: BlockMoveRegions,
  ids: readonly string[],
): BlockMovePosition[] {
  const selected = new Set(ids);
  const previous: Animation[] = [];
  const positions = ids.flatMap((id) => {
    const block = regions.get(id, "shell", root);
    if (!block || hasSelectedAncestor(block, selected, root)) {
      return [];
    }
    const rect = block.getBoundingClientRect();
    const scale = (block.offsetWidth ? rect.width / block.offsetWidth : 1) || 1;
    previous.push(...block.getAnimations());
    return [
      {
        id,
        left: rect.left,
        top: rect.top,
        width: rect.width / scale,
        height: rect.height / scale,
      },
    ];
  });
  cancelBlockMoves(previous);
  return positions;
}

/**
 * Checks whether another selected block already moves this subtree.
 *
 * @param block - Mounted block shell to inspect.
 * @param selected - IDs participating in the current structural move.
 * @param root - Boundary of the current Page occurrence.
 * @returns True when a selected ancestor inside this occurrence contains the block.
 */
function hasSelectedAncestor(
  block: HTMLElement,
  selected: ReadonlySet<string>,
  root: HTMLElement,
): boolean {
  let ancestor = block.parentElement?.closest<HTMLElement>(BLOCK_ID_SELECTOR);
  while (ancestor && root.contains(ancestor)) {
    if (ancestor.dataset.blockId && selected.has(ancestor.dataset.blockId)) {
      return true;
    }
    ancestor = ancestor.parentElement?.closest<HTMLElement>(BLOCK_ID_SELECTOR);
  }
  return false;
}
