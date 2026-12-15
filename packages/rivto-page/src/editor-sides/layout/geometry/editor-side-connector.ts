/** Compute item-local SVG curves from viewport measurements of the row and its cards. */
import type { EditorSideConnectorMode } from "../../types";

/** Viewport coordinates needed to calculate connector endpoints. */
type EditorSideConnectorBounds = Pick<DOMRectReadOnly, "bottom" | "left" | "right" | "top">;

/** Inputs for one side item's connector path. */
type EditorSideConnectorPathInput = {
  /** Anchor row bounds from the current layout pass. */
  readonly anchor: EditorSideConnectorBounds;
  /** Measured card bounds in rendered order. */
  readonly cards: readonly EditorSideConnectorBounds[];
  /** Side item bounds from the current layout pass. */
  readonly item: EditorSideConnectorBounds;
  /** Anchor row center in item-local coordinates. */
  readonly anchorY: number;
  /** Selected connector layout. */
  readonly mode: EditorSideConnectorMode;
  /** Physical side occupied by the item. */
  readonly placement: "left" | "right";
};

/**
 * Builds connector curves from selected card geometry to the anchor row.
 *
 * Non-disabled modes fall back to the item bounds when a lightweight renderer
 * has no cards. Center mode uses the union's page-facing edge and outer vertical
 * midpoint, while all mode retains one curve per card.
 *
 * @param input - Current item, card, and anchor geometry.
 * @param input.anchor - Anchor row bounds from the current layout pass.
 * @param input.anchorY - Anchor row center in item-local coordinates.
 * @param input.cards - Measured card bounds in rendered order.
 * @param input.item - Side item bounds from the current layout pass.
 * @param input.mode - Connector layout selected by the extension.
 * @param input.placement - Physical side occupied by the item.
 * @returns One SVG path containing the selected curves, or undefined when disabled.
 */
export function getEditorSideConnectorPath({
  anchor,
  anchorY,
  cards,
  item,
  mode,
  placement,
}: EditorSideConnectorPathInput): string | undefined {
  if (mode === "none") {
    return undefined;
  }
  const targets = cards.length ? cards : [item];
  let selected = targets;
  if (mode === "center") {
    selected = [getBoundsUnion(targets)];
  } else if (mode === "first") {
    selected = [targets[0]!];
  }
  const endX = (placement === "left" ? anchor.left : anchor.right) - item.left;
  return selected
    .map((bounds) => {
      const startX = (placement === "left" ? bounds.right : bounds.left) - item.left;
      const startY = (bounds.top + bounds.bottom) / 2 - item.top;
      const middleX = (startX + endX) / 2;
      return `M ${startX} ${startY} C ${middleX} ${startY}, ${middleX} ${anchorY}, ${endX} ${anchorY}`;
    })
    .join(" ");
}

/**
 * Encloses every supplied rectangle without depending on equal card sizes.
 *
 * @param bounds - Non-empty card or item bounds.
 * @returns The smallest axis-aligned rectangle containing every input.
 */
function getBoundsUnion(bounds: readonly EditorSideConnectorBounds[]): EditorSideConnectorBounds {
  let { bottom, left, right, top } = bounds[0]!;
  for (let index = 1; index < bounds.length; index += 1) {
    const current = bounds[index]!;
    bottom = Math.max(bottom, current.bottom);
    left = Math.min(left, current.left);
    right = Math.max(right, current.right);
    top = Math.min(top, current.top);
  }
  return { bottom, left, right, top };
}
