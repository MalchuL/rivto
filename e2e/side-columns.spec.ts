/** Browser interaction with an editable side item during Page virtualization. */
import { expect, test } from "@playwright/test";
import {
  BLOCK_ID_ATTRIBUTE,
  BLOCK_ROW_SELECTOR,
  ROOT_BLOCK_SELECTOR,
  hostBlockIdSelector,
} from "./dom-markers";

test("keeps a side note draft while scrolling its block out of the DOM and back", async ({
  page,
}) => {
  await page.goto("/?sideColumns=1&repeat=15");
  const note = page.getByLabel("Side note", { exact: true });
  const anchorId = await page.locator(ROOT_BLOCK_SELECTOR).first().getAttribute(BLOCK_ID_ATTRIBUTE);
  const anchor = page.locator(hostBlockIdSelector(anchorId!));
  const original = await note.elementHandle();

  // In Firefox a pending caret scroll after fill() can undo an immediate scrollTo().
  await note.click();
  await page.keyboard.type("Draft");
  await note.blur();
  await page.mouse.move(8, 8);

  // One wheel event can move less than the editor's overscan distance.
  await expect
    .poll(async () => {
      await page.mouse.wheel(0, 600);
      return anchor.count();
    })
    .toBe(0);
  await expect(note).toBeHidden();
  await expect(note).toBeAttached();
  await expect
    .poll(async () => {
      await page.mouse.wheel(0, -600);
      return page.evaluate(() => window.scrollY);
    })
    .toBe(0);

  await expect(anchor).toBeInViewport();
  await expect(note).toBeInViewport();
  await expect(note).toHaveValue("Draft");
  expect(await note.evaluate((input, previous) => input === previous, original)).toBe(true);
  const row = await anchor.locator(BLOCK_ROW_SELECTOR).first().boundingBox();
  const input = await note.boundingBox();
  expect(input!.y + input!.height / 2).toBeCloseTo(row!.y + row!.height / 2, 0);
});
