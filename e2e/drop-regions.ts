import { expect, type Locator, type Page } from "@playwright/test";

/** Physical test area measured from existing layout rather than generated hitbox DOM. */
export interface DropRegionBox {
  x: number;
  y: number;
  width: number;
  height: number;
}
/** Existing anchor with live physical edge geometry. */
export interface DropRegion {
  /**
   * Reads the current edge after layout/scroll changes.
   *
   * @returns Viewport rectangle whose center exercises the declared action.
   */
  boundingBox(): Promise<DropRegionBox>;
  /**
   * Scrolls the real anchor into view.
   *
   * @returns Resolves after scrolling settles.
   */
  scrollIntoViewIfNeeded(): Promise<void>;
}

/**
 * Derives a gesture point from existing block geometry, independently of target registration.
 *
 * @param block - Existing block shell or its row descendant.
 * @param position - Sibling boundary or explicit append area to exercise.
 * @returns Live geometry without requiring any dedicated drop-region element.
 */
export async function blockDropRegion(
  block: Locator,
  position: "before" | "after" | "inside",
): Promise<DropRegion> {
  const shell = block.locator("xpath=ancestor-or-self::*[@data-block-id][1]");
  return {
    /**
     * Makes the existing shell visible for the next measurement.
     *
     * @returns Resolves when scrolling finishes.
     */
    scrollIntoViewIfNeeded: () => shell.scrollIntoViewIfNeeded(),
    /**
     * Measures the existing layout without consulting the editor's target resolver.
     *
     * @returns A physical edge or background hit area.
     */
    boundingBox: () =>
      shell.evaluate((node, position) => {
        const element = node as HTMLElement;
        const wrapper = element.closest<HTMLElement>(".rivto-block-drop-wrapper");
        const item = wrapper?.dataset.blockItemId === element.dataset.blockId ? wrapper : null;
        const layout = element.parentElement?.closest<HTMLElement>("[data-block-drop-axis]");
        const rect = (item ?? element).getBoundingClientRect();
        if (position === "inside") {
          const children = element.querySelector<HTMLElement>(":scope > .rivto-block-children");
          if (children) {
            const bounds = children.getBoundingClientRect();
            for (const [x, y] of [
              [bounds.left + 2, bounds.top + 2],
              [bounds.left + 2, bounds.bottom - 2],
              [bounds.right - 2, bounds.bottom - 2],
            ]) {
              if (document.elementFromPoint(x, y) === children) {
                return { x: x - 1, y: y - 1, width: 2, height: 2 };
              }
            }
          }
          const content = item?.querySelector<HTMLElement>(
            ":scope > .rivto-block-drop-wrapper-content",
          );
          const bounds = content?.getBoundingClientRect() ?? rect;
          return {
            x: bounds.left + bounds.width * 0.75,
            y: bounds.bottom - 3,
            width: 2,
            height: 2,
          };
        }
        if (layout?.dataset.blockDropAxis === "horizontal") {
          const end = (position === "after") !== (getComputedStyle(element).direction === "rtl");
          return {
            x: end ? rect.right - 4 : rect.left + 2,
            y: rect.top + rect.height / 2,
            width: 2,
            height: 2,
          };
        }
        return {
          x: rect.left + 3,
          y: position === "after" ? rect.bottom - 4 : rect.top + 2,
          width: 2,
          height: 2,
        };
      }, position),
  };
}

/**
 * Verifies actual composited paint at the center of the visible insertion line or an inside outline's edge.
 *
 * @param page - Active gesture whose line or receiving outline is within the viewport.
 * @param outlineId - Optional receiving block whose left outline edge is sampled instead of a line.
 * @returns Resolves after its screenshot pixel matches the opaque indicator color.
 */
export async function expectPaintedBoundary(page: Page, outlineId?: string) {
  const line = outlineId
    ? page.locator(`[data-block-id="${outlineId}"]`)
    : page.locator(".rivto-block-drop-line:visible");
  const box = (await line.boundingBox())!;
  const expected = await line.evaluate((element, outline) => {
    const style = getComputedStyle(element);
    const color = outline ? getComputedStyle(element, "::after").boxShadow : style.backgroundColor;
    return color.match(/\d+/g)!.map(Number);
  }, Boolean(outlineId));
  const png = await page.screenshot({ scale: "css", animations: "disabled" });
  const pixel = await page.evaluate(
    async ({ source, x, y }) => {
      const image = new Image();
      image.src = source;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext("2d")!;
      context.drawImage(image, 0, 0);
      return Array.from(context.getImageData(x, y, 1, 1).data);
    },
    {
      source: `data:image/png;base64,${png.toString("base64")}`,
      x: Math.floor(box.x + (outlineId ? 1 : box.width / 2)),
      y: Math.floor(box.y + box.height / 2),
    },
  );
  expect(pixel).toEqual([...expected.slice(0, 3), 255]);
}
