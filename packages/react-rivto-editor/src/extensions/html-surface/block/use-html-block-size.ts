/** Retains a live HTML block's iframe measurement in its block editor. */
import { useBlockViewState } from "@chulane/rivto-page";
import type { Dispatch, SetStateAction } from "react";
import { useMeasuredSize } from "../../../hooks/use-measured-size";
import type { HtmlFrameSize } from "../types";

/**
 * Reads and updates the last accepted iframe size for one block.
 *
 * The block editor retains the size across remounts and releases it on block
 * deletion or editor destruction. Width records where the content was measured.
 * Assigning undefined removes the field, and equal dimensions reuse the state.
 *
 * @param blockId - Stable ID of the block in the current block editor.
 * @returns The current size, or undefined if absent or invalid, and a setter
 * accepting replacements or functions of the latest size.
 * @throws If called outside a block editor scope.
 */
export function useHtmlBlockSize(
  blockId: string,
): readonly [HtmlFrameSize | undefined, Dispatch<SetStateAction<HtmlFrameSize | undefined>>] {
  return useMeasuredSize(useBlockViewState(blockId), "htmlFrameSize");
}
