/** Pasting, editing and converting side-note content with registered renderers and slash commands. */
import { expect, test } from "@playwright/test";

test("replaces an empty side block with pasted content and restores it on undo", async ({
  page,
}) => {
  await page.goto("/");
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  const input = side.getByRole("textbox", { name: "Markdown block content" }).first();
  const id = await input
    .locator("xpath=ancestor::*[@data-block-id][1]")
    .getAttribute("data-block-id");
  await page.evaluate((blockId) => {
    window.__rivtoDemo.editor.blocks.updateBlock(blockId!, { content: "" });
    window.__rivtoDemo.editor.history.clear();
  }, id);
  await input.click();
  await input.evaluate((element) => {
    const data = new DataTransfer();
    data.setData("text/html", "<p>Side clipboard content</p>");
    data.setData("text/plain", "Side clipboard content");
    const event = new ClipboardEvent("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: data });
    element.dispatchEvent(event);
  });
  await expect(side.getByRole("textbox", { name: "Markdown block content" })).toHaveText(
    "Side clipboard content",
  );
  await expect
    .poll(() => page.evaluate((blockId) => window.__rivtoDemo.editor.blocks.hasBlock(blockId!), id))
    .toBe(false);
  await page.keyboard.press("ControlOrMeta+z");
  await expect
    .poll(() => page.evaluate((blockId) => window.__rivtoDemo.editor.blocks.hasBlock(blockId!), id))
    .toBe(true);
  await expect(input).toHaveText("");
});

test("converts a side paragraph with a slash command and undoes the conversion", async ({
  page,
}) => {
  await page.goto("/");
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  const editor = side.getByRole("textbox", { name: "Markdown block content" });
  await editor.click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" /slider");
  await expect(page.locator('[data-slash-command="type.demo.slider"]')).toBeVisible();
  await expect(page.locator('[data-slash-command="block.delete"]')).toHaveCount(0);
  await page.keyboard.press("Enter");
  const slider = side.locator('[data-side-block-card] input[type="range"]');
  await expect(slider).toBeVisible();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(side.getByRole("textbox", { name: "Markdown block content" })).toContainText(
    "/slider",
  );
});

test("renders and edits a side paragraph with the registered Markdown component", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  const editor = side.getByRole("textbox", { name: "Markdown block content" });
  await expect(editor).toBeVisible();
  await editor.click();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type("**Formatted side text**");
  await expect(editor).toHaveText("**Formatted side text**");
  await editor.blur();
  await expect(side.locator(".markdown-preview strong")).toHaveText("Formatted side text");
  await expect(side.locator("[data-drop-target]")).toHaveCount(0);
});

test("updates a side slider without changing the document block tree", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  const rootIds = await page.evaluate(() => window.__rivtoDemo.editor.blocks.getRootIds());
  await side.getByRole("textbox", { name: "Markdown block content" }).click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" /slider");
  await expect(page.locator('[data-slash-command="type.demo.slider"]')).toBeVisible();
  await page.keyboard.press("Enter");
  const slider = side.getByRole("slider", { name: "Slider value" });
  await expect(slider).toBeVisible();
  await slider.focus();
  await page.keyboard.press("ArrowRight");
  await expect(slider).toHaveValue("51");
  expect(await page.evaluate(() => window.__rivtoDemo.editor.blocks.getRootIds())).toEqual(rootIds);
});

test("converts a side block to a counter and updates it", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  await side.getByRole("textbox", { name: "Markdown block content" }).click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" /counter");
  await expect(page.locator('[data-slash-command="type.demo.counter"]')).toBeVisible();
  await page.keyboard.press("Enter");
  await side.getByRole("button", { name: "Count: 0" }).click();
  await expect(side.getByRole("button", { name: "Count: 1" })).toBeVisible();
});

test("inserts a separator and a writing block in a side note", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  await side.getByRole("textbox", { name: "Markdown block content" }).click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" /separator");
  await expect(page.locator('[data-slash-command="block.separator.insert"]')).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(side.getByRole("separator", { name: "Block element separator" })).toBeVisible();
  await expect(side.locator("[data-side-block-card]")).toHaveCount(3);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(side.locator("[data-side-block-card]")).toHaveCount(1);
});

test("duplicates a side block using the shared slash command", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  const rootIds = await page.evaluate(() => window.__rivtoDemo.editor.blocks.getRootIds());
  const original = await side
    .getByRole("textbox", { name: "Markdown block content" })
    .textContent();
  await side.getByRole("textbox", { name: "Markdown block content" }).click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" /duplicate");
  await page.keyboard.press("Enter");
  await expect(side.locator("[data-side-block-card]")).toHaveCount(2);
  await expect(side.getByRole("textbox", { name: "Markdown block content" })).toHaveText([
    original!,
    original!,
  ]);
  expect(await page.evaluate(() => window.__rivtoDemo.editor.blocks.getRootIds())).toEqual(rootIds);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(side.locator("[data-side-block-card]")).toHaveCount(1);
});

test("deletes a side block using the shared slash command", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const today = page.locator('[data-journal-document="today"]');
  const side = today.locator('[data-side-block-placement="left"]');
  const rootIds = await page.evaluate(() => window.__rivtoDemo.editor.blocks.getRootIds());
  await side.getByRole("textbox", { name: "Markdown block content" }).click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" /delete");
  await expect(page.locator('[data-slash-command="block.delete"]')).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(side.locator("[data-side-block-card]")).toHaveCount(0);
  expect(await page.evaluate(() => window.__rivtoDemo.editor.blocks.getRootIds())).toEqual(rootIds);
});
