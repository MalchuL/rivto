/** Card insertion and deletion gestures shared by side-block scenarios. */
import type { Locator, Page } from "@playwright/test";

/**
 * Adds a writing block through the empty control or the editor's Enter command.
 *
 * @param page - Browser receiving keyboard input.
 * @param side - Side-note occurrence containing the writing blocks.
 * @returns Resolves after the insertion gesture is sent.
 * @throws If neither the add control nor a card can receive the gesture.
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
 * @throws If an unselected card has no clickable block content.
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
