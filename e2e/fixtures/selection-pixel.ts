import type { Locator, Page } from "@playwright/test";

/**
 * Reads a rendered screenshot pixel in an opaque or blank part of a child surface.
 *
 * Browser canvas decodes the screenshot so the assertion covers actual composited
 * paint, including opaque container backgrounds and iframe contents, beyond shell CSS values.
 *
 * @param page - Test-owned browser page used to decode the image.
 * @param board - Block, container or enclosing canvas card containing the sample.
 * @param sample - Child surface with empty space near its right edge.
 * @param paint - Sample the fill by default or the left edge of the selection outline.
 * @returns RGBA bytes eight pixels below the top for fills or a quarter down the left outline,
 * clear of the canvas resize handle at its midpoint.
 */
export async function selectionPixel(
  page: Page,
  board: Locator,
  sample: Locator,
  paint: "fill" | "outline" = "fill",
): Promise<number[]> {
  const outer = (await board.boundingBox())!;
  const inner = (await sample.boundingBox())!;
  const png = await board.screenshot({ animations: "disabled" });
  return page.evaluate(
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
      x: Math.round(inner.x - outer.x + (paint === "outline" ? -1 : inner.width - 20)),
      y: Math.round(inner.y - outer.y + (paint === "outline" ? inner.height / 4 : 8)),
    },
  );
}
