/** Gestures and layout assertions shared by side-block scenarios. */
import { expect, type Locator, type Page } from "@playwright/test";

/**
 * Adds a writing block through the empty control or the editor's Enter command.
 *
 * @param page - Browser receiving keyboard input.
 * @param side - Side-note occurrence containing the writing blocks.
 * @returns Resolves after the insertion gesture is sent.
 */
export async function addSideBlock(page: Page, side: Locator): Promise<void> {
  const add = side.getByRole("button", { name: /Press to add a block/ });
  if (await add.count()) {
    await add.click();
    return;
  }
  const inputs = side.getByRole("textbox", { name: "Markdown block content" });
  if (await inputs.count()) {
    await inputs.last().click();
    await page.keyboard.press("ControlOrMeta+End");
  } else {
    await side
      .locator("[data-side-block-card]")
      .last()
      .click({ modifiers: ["Control"] });
  }
  await page.keyboard.press("Enter");
}

/**
 * Deletes one side card using the editor's structural keyboard selection.
 *
 * @param page - Browser receiving keyboard input.
 * @param card - Card whose block should be selected and deleted.
 * @returns Resolves after the deletion gesture is sent.
 */
export async function deleteSideCard(page: Page, card: Locator): Promise<void> {
  if (!(await card.locator(".rivto-block[data-block-selected]").count())) {
    await card
      .locator("[data-block-content]")
      .first()
      .click({ modifiers: ["Control"] });
  }
  await page.keyboard.press("Delete");
}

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
