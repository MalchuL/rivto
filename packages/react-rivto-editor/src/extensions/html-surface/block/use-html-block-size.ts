/** Retains a live HTML block's iframe measurement in its block editor. */
import { useBlockViewState } from "@chulane/rivto-page";
import { useCallback, type Dispatch, type SetStateAction } from "react";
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
  const [state, setState] = useBlockViewState(blockId);
  const setSize = useCallback<Dispatch<SetStateAction<HtmlFrameSize | undefined>>>(
    (update) =>
      setState((current) => {
        const value = current.htmlFrameSize;
        const previous = isHtmlFrameSize(value) ? value : undefined;
        const next = typeof update === "function" ? update(previous) : update;
        if (next === undefined) {
          if (!Object.hasOwn(current, "htmlFrameSize")) {
            return current;
          }
          const remaining = { ...current };
          delete remaining.htmlFrameSize;
          return remaining;
        }
        if (previous?.width === next.width && previous.height === next.height) {
          return current;
        }
        return { ...current, htmlFrameSize: next };
      }),
    [setState],
  );
  const value = state.htmlFrameSize;
  return [isHtmlFrameSize(value) ? value : undefined, setSize];
}

/**
 * Checks the iframe measurement from the block editor's untyped view state.
 *
 * @param value - Value of the HTML extension's field.
 * @returns Whether both dimensions are finite, with a positive width and
 * nonnegative height.
 */
function isHtmlFrameSize(value: unknown): value is HtmlFrameSize {
  if (typeof value !== "object" || value === null || !("width" in value) || !("height" in value)) {
    return false;
  }
  const { width, height } = value;
  return (
    typeof width === "number" &&
    Number.isFinite(width) &&
    width > 0 &&
    typeof height === "number" &&
    Number.isFinite(height) &&
    height >= 0
  );
}
