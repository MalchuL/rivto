import { useLayoutEffect, useState } from "react";
import type { EditorSideLayoutOptions } from "../types";
import { observeEditorSideLayout } from "./observe-editor-side-layout";
import type { EditorSideLayout, EditorSidePosition } from "./types";

/**
 * Measures mounted anchors and keeps side components aligned as the page changes.
 *
 * Reserved space is applied to the owning block and restored on cleanup. Missing or
 * virtualized anchors leave their side content hidden until their occurrence mounts.
 *
 * @param boundary - Occurrence-local positioning container, or null before mount.
 * @param root - Current page surface, or null before attachment.
 * @param sides - Side records in stable creation order.
 * @param layout - Optional positioning rules for each side column.
 * @returns Current positions keyed by side identity, omitting unmounted anchors.
 * The hook releases its observers and restores temporary block margins on cleanup.
 */
export function useEditorSideLayout(
  boundary: HTMLDivElement | null,
  root: HTMLElement | null,
  sides: readonly EditorSideLayout[],
  layout: EditorSideLayoutOptions | undefined,
): Record<string, EditorSidePosition> {
  const [positions, setPositions] = useState<Record<string, EditorSidePosition>>(() =>
    Object.create(null),
  );
  useLayoutEffect(() => {
    if (!boundary || !root || !sides.length) {
      setPositions(Object.create(null));
      return;
    }
    return observeEditorSideLayout(boundary, root, sides, layout, setPositions);
  }, [boundary, root, sides, layout]);
  return positions;
}
