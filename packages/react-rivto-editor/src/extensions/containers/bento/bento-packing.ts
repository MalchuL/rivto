import { RESIZING_PLACEMENT_ATTRIBUTE } from "../block-resize/block-resize-constants";
import { BENTO_TILE_ITEM_CLASS } from "./bento-constants";

interface Space {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * Subtracts one occupied rectangle from the available placement areas.
 *
 * The remaining strips may overlap: a later tile can span the full width below
 * this one or the full height beside it. Contained strips add no fitting options.
 *
 * @param spaces - Empty rectangles before placing this tile.
 * @param tile - Tile in board-local CSS pixels.
 * @returns Maximal empty rectangles in topmost, then inline-start order.
 */
function remainingSpaces(spaces: Space[], tile: Space): Space[] {
  const strips: Space[] = [];
  for (const s of spaces) {
    if (
      tile.left >= s.right ||
      tile.right <= s.left ||
      tile.bottom <= s.top ||
      tile.top >= s.bottom
    ) {
      strips.push(s);
      continue;
    }
    if (s.left < tile.left) {
      strips.push({ ...s, right: tile.left });
    }
    if (tile.right < s.right) {
      strips.push({ ...s, left: tile.right });
    }
    if (s.top < tile.top) {
      strips.push({ ...s, bottom: tile.top });
    }
    if (tile.bottom < s.bottom) {
      strips.push({ ...s, top: tile.bottom });
    }
  }
  // At equal origins, visit the larger space first. Any containing rectangle
  // then precedes its contained strips, including duplicate rectangles.
  strips.sort(
    (a, b) => a.top - b.top || a.left - b.left || b.right - a.right || b.bottom - a.bottom,
  );
  const free: Space[] = [];
  for (const strip of strips) {
    if (
      !free.some((s) => s.left <= strip.left && s.right >= strip.right && s.bottom >= strip.bottom)
    ) {
      free.push(strip);
    }
  }
  return free;
}

/**
 * Places the measured direct children without moving their DOM or changing the document.
 *
 * @param host - Single-cell grid defining the common origin for this board occurrence.
 * @param tiles - Direct tile placements in document order.
 * @param dense - Whether to search all free spaces instead of sliding straight up from the wrapped position.
 * @returns Updates logical offsets and reserves the packed collection's full height.
 */
function packTiles(host: HTMLElement, tiles: HTMLElement[], dense: boolean): void {
  if (host.hidden || tiles.some((tile) => tile.hasAttribute(RESIZING_PLACEMENT_ATTRIBUTE))) {
    return;
  }
  const style = getComputedStyle(host);
  const width = parseFloat(style.gridTemplateColumns);
  if (!(width > 0)) {
    return;
  }
  const sizes = tiles.map((tile) => {
    const size = getComputedStyle(tile);
    return { width: Math.min(width, parseFloat(size.width)), height: parseFloat(size.height) };
  });
  let spaces = [{ left: 0, top: 0, right: width, bottom: Infinity }];
  let height = 0;
  let inlineStart = 0;
  for (const [index, tile] of tiles.entries()) {
    const size = sizes[index]!;
    if (inlineStart + size.width > width) {
      inlineStart = 0;
    }
    // A space open to the bottom is reachable by sliding straight up. A bounded
    // hole could fit the tile but reaching it would cross an earlier block.
    const space = dense
      ? spaces.find((s) => s.right - s.left >= size.width && s.bottom - s.top >= size.height)
      : spaces.find(
          (s) =>
            s.bottom === Infinity && s.left <= inlineStart && inlineStart + size.width <= s.right,
        );
    if (!space) {
      continue;
    }
    const left = dense ? space.left : inlineStart;
    tile.style.insetInlineStart = `${left}px`;
    tile.style.insetBlockStart = `${space.top}px`;
    const bottom = space.top + size.height;
    inlineStart = left + size.width;
    spaces = remainingSpaces(spaces, { left, top: space.top, right: inlineStart, bottom });
    height = Math.max(height, bottom);
  }
  host.style.gridTemplateRows = `${height}px`;
}

/**
 * Tracks the available width, mounted children, and intrinsic tile sizes of one board.
 *
 * Preview sizes do not displace siblings. Removing the gesture marker repacks even
 * if the committed size is identical to the last observed preview size.
 *
 * @param host - Canonical Page child host; nested boards manage themselves.
 * @param dense - Whether this editor permits horizontal as well as vertical packing.
 * @returns Cleanup that stops observing this occurrence and its direct placements.
 */
export function observeBentoPacking(host: HTMLElement, dense: boolean): () => void {
  let tiles: HTMLElement[] = [];
  const pack = () => packTiles(host, tiles, dense);
  let frame = 0;
  const schedule = () => {
    if (!frame) {
      frame = requestAnimationFrame(() => {
        frame = 0;
        pack();
      });
    }
  };
  const resize = new ResizeObserver(schedule);
  const gestures = new MutationObserver(schedule);
  const refresh = () => {
    resize.disconnect();
    gestures.disconnect();
    tiles = Array.from(host.children).filter(
      (el): el is HTMLElement =>
        el instanceof HTMLElement && el.classList.contains(BENTO_TILE_ITEM_CLASS),
    );
    resize.observe(host);
    for (const tile of tiles) {
      resize.observe(tile, { box: "border-box" });
      gestures.observe(tile, { attributeFilter: [RESIZING_PLACEMENT_ATTRIBUTE] });
    }
    pack();
  };
  const children = new MutationObserver(refresh);
  children.observe(host, { childList: true });
  refresh();
  return () => {
    resize.disconnect();
    gestures.disconnect();
    children.disconnect();
    cancelAnimationFrame(frame);
  };
}
