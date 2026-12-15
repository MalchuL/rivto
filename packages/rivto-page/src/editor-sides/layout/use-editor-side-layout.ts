import { useLayoutEffect, useState } from "react";
import type { EditorSideConnectorMode } from "../types";
import type { SideColumnSnapshot } from "../side-layout-controller";
import { observeEditorSideLayout } from "./observe-editor-side-layout";
import type { EditorSidePosition, SideLayoutBounds, SideLayoutElements } from "./types";

/**
 * Measures mounted anchors and keeps side components aligned as the page changes.
 *
 * Reserved space is applied to the owning block and restored on cleanup. Missing or
 * virtualized anchors leave their side content hidden until their occurrence mounts.
 *
 * @param boundary - Occurrence-local positioning container, or null before mount.
 * @param root - Current page surface, or null before attachment.
 * @param columns - Stable layout snapshot in column and item order.
 * @param elements - Columns and live item elements registered by React within this Page occurrence.
 * @param connectors - Shared connector presentation for the side columns.
 * @returns Shared viewport bounds and current positions keyed by side identity, omitting unmounted anchors.
 * The hook releases its observers and restores temporary block margins on cleanup.
 */
export function useEditorSideLayout(
  boundary: HTMLDivElement | null,
  root: HTMLElement | null,
  columns: readonly SideColumnSnapshot[],
  elements: SideLayoutElements,
  connectors?: EditorSideConnectorMode,
) {
  const [bounds, setBounds] = useState<SideLayoutBounds | null>(null);
  const [positions, setPositions] = useState<Record<string, EditorSidePosition>>(() =>
    Object.create(null),
  );
  useLayoutEffect(() => {
    if (!boundary || !root || !columns.length) {
      setBounds(null);
      setPositions(Object.create(null));
      return;
    }
    return observeEditorSideLayout(
      boundary,
      root,
      columns,
      elements,
      connectors,
      (next) => setPositions((previous) => (samePositions(previous, next) ? previous : next)),
      (next) => setBounds((previous) => (previous && sameBounds(previous, next) ? previous : next)),
    );
  }, [boundary, root, columns, elements, connectors]);
  return { positions, bounds };
}

/**
 * Compares offsets to avoid rendering again after an unchanged measurement.
 *
 * @param left - Previously published positions.
 * @param right - Newly measured positions.
 * @returns Whether every ID has the same geometry and connector path.
 */
function samePositions(
  left: Record<string, EditorSidePosition>,
  right: Record<string, EditorSidePosition>,
): boolean {
  const keys = Object.keys(left);
  return (
    keys.length === Object.keys(right).length &&
    keys.every(
      (id) =>
        left[id]?.top === right[id]?.top &&
        left[id]?.placement === right[id]?.placement &&
        left[id]?.spacing === right[id]?.spacing &&
        left[id]?.connector === right[id]?.connector,
    )
  );
}

/**
 * Compares viewport coordinates without relying on DOMRect object identity.
 *
 * @param a - Last published bounds.
 * @param b - Current measurement.
 * @returns Whether position and size stayed unchanged.
 */
function sameBounds(a: SideLayoutBounds, b: SideLayoutBounds): boolean {
  const sameRect = (a: DOMRectReadOnly, b: DOMRectReadOnly) =>
    a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height;
  return sameRect(a.editorRect, b.editorRect) && sameRect(a.containerRect, b.containerRect);
}
