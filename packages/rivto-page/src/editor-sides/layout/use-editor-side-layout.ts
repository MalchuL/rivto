import { useLayoutEffect, useState } from "react";
import type { EditorSideConnectorMode } from "../types";
import type { SideColumnSnapshot } from "../side-layout-controller";
import { observeEditorSideLayout } from "./observe-editor-side-layout";
import type { EditorSidePosition } from "./types";

/**
 * Measures mounted anchors and keeps side components aligned as the page changes.
 *
 * Reserved space is applied to the owning block and restored on cleanup. Missing or
 * virtualized anchors leave their side content hidden until their occurrence mounts.
 *
 * @param boundary - Occurrence-local positioning container, or null before mount.
 * @param root - Current page surface, or null before attachment.
 * @param columns - Stable layout snapshot in column and item order.
 * @param connectors - Shared connector presentation for the side columns.
 * @returns Current positions keyed by side identity, omitting unmounted anchors.
 * The hook releases its observers and restores temporary block margins on cleanup.
 */
export function useEditorSideLayout(
  boundary: HTMLDivElement | null,
  root: HTMLElement | null,
  columns: readonly SideColumnSnapshot[],
  connectors?: EditorSideConnectorMode,
): Record<string, EditorSidePosition> {
  const [positions, setPositions] = useState<Record<string, EditorSidePosition>>(() =>
    Object.create(null),
  );
  useLayoutEffect(() => {
    if (!boundary || !root || !columns.some((column) => column.items.length)) {
      setPositions(Object.create(null));
      return;
    }
    return observeEditorSideLayout(boundary, root, columns, connectors, setPositions);
  }, [boundary, root, columns, connectors]);
  return positions;
}
