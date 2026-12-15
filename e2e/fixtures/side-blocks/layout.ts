/** Frame waits and anchor alignment checks for mounted side items. */
import { expect, type Locator, type Page } from "@playwright/test";

/**
 * Waits for two browser frames so layout observers can settle.
 *
 * @param page - Browser page containing the observed layout.
 * @returns Resolves after the second animation frame.
 */
export async function waitTwoFrames(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
}

/**
 * Waits until a side item aligns to its anchor's own row.
 *
 * @param anchor - Rendered document block containing the row.
 * @param side - Rendered side item.
 * @param alignment - Edges or centers to compare. Defaults to vertical centers.
 * @returns Resolves after the selected coordinates are within two CSS pixels.
 * @throws If the row and side item do not align before the assertion timeout.
 */
export async function expectAligned(
  anchor: Locator,
  side: Locator,
  alignment: "center" | "top" = "center",
): Promise<void> {
  await expect
    .poll(async () => {
      const row = await anchor.locator(":scope > .rivto-block-row").boundingBox();
      const item = await side.boundingBox();
      if (!row || !item) {
        return Infinity;
      }
      const offset = alignment === "center" ? (row.height - item.height) / 2 : 0;
      return Math.abs(row.y - item.y + offset);
    })
    .toBeLessThan(2);
}
