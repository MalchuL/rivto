/** Indentation, keyboard moves, merges and text selection in side notes. */
import { expect, test } from "@playwright/test";
import { addSideBlock } from "../../fixtures/side-blocks/gestures";

test("indents and outdents side writing blocks with the keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  await addSideBlock(page, side);
  const second = side.getByRole("textbox", { name: "Markdown block content" }).nth(1);
  await second.fill("Nested writing block");
  await second.press("Tab");
  const roots = side.locator("[data-side-block-card]");
  await expect(roots).toHaveCount(1);
  await expect(roots.first().getByRole("textbox", { name: "Markdown block content" })).toHaveCount(
    2,
  );
  await page.evaluate(() => window.__rivtoDemo.editor.history.undo());
  await expect(roots).toHaveCount(2);
  await page.evaluate(() => window.__rivtoDemo.editor.history.redo());
  await expect(roots).toHaveCount(1);
  await second.press("Shift+Tab");
  await expect(roots).toHaveCount(2);
});

test("respects registered move restrictions when indenting side blocks", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  await addSideBlock(page, side);
  const inputs = side.getByRole("textbox", { name: "Markdown block content" });
  const parentId = await inputs
    .first()
    .evaluate((input) => input.closest<HTMLElement>("[data-block-id]")?.dataset.blockId);
  await page.evaluate((id) => {
    window.__rivtoDemo.reactEditor.blockBehaviors.register({
      isAvailable: (block) => block.id === id,
      canMove: () => false,
    });
  }, parentId);
  await inputs.nth(1).fill("Keep at root");
  await inputs.nth(1).press("Tab");
  await expect(side.locator("[data-side-block-card]")).toHaveCount(2);
  await expect(inputs.nth(1)).toHaveText("Keep at root");
});

test("moves side blocks with the keyboard and undoes the move", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  await addSideBlock(page, side);
  const inputs = side.getByRole("textbox", { name: "Markdown block content" });
  await inputs.nth(1).fill("Second block");
  await inputs.nth(1).press("Alt+Shift+ArrowUp");
  await expect(inputs.first()).toHaveText("Second block");
  await page.evaluate(() => window.__rivtoDemo.editor.history.undo());
  await expect(inputs.nth(1)).toHaveText("Second block");
});

test("registered commands can indent and outdent side blocks", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  await page.evaluate(() => {
    const commands = window.__rivtoDemo.reactEditor.slashCommands;
    commands.register({
      id: "test.side-indent",
      title: "Side indent",
      keywords: ["side-indent"],
      execute: ({ reactPanel, blockId }) => reactPanel.blocks.indentBlock(blockId),
    });
    commands.register({
      id: "test.side-outdent",
      title: "Side outdent",
      keywords: ["side-outdent"],
      execute: ({ reactPanel, blockId }) => reactPanel.blocks.outdentBlock(blockId),
    });
  });
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  await addSideBlock(page, side);
  let child = side.getByRole("textbox", { name: "Markdown block content" }).nth(1);
  await child.fill("Child");
  await page.keyboard.type(" /side-indent");
  await page.locator('[data-slash-command="test.side-indent"]').click();
  await expect(side.locator("[data-side-block-card]")).toHaveCount(1);
  child = side.getByRole("textbox", { name: "Markdown block content" }).nth(1);
  await child.click();
  await child.press("ControlOrMeta+End");
  await page.keyboard.type(" /side-outdent");
  await page.locator('[data-slash-command="test.side-outdent"]').click();
  await expect(side.locator("[data-side-block-card]")).toHaveCount(2);
  await expect(side.getByRole("textbox", { name: "Markdown block content" }).nth(1)).toHaveText(
    "Child ",
  );
});

test("merges adjacent side writing blocks with Backspace and undoes the merge", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  await addSideBlock(page, side);
  const inputs = side.getByRole("textbox", { name: "Markdown block content" });
  const firstText = await inputs.first().textContent();
  await inputs.nth(1).fill("Second block");
  await inputs.nth(1).press("ControlOrMeta+Home");
  await page.keyboard.press("Backspace");
  await expect(side.locator("[data-side-block-card]")).toHaveCount(1);
  await expect(inputs.first()).toHaveText(`${firstText}Second block`);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(side.locator("[data-side-block-card]")).toHaveCount(2);
  await expect(inputs.nth(1)).toHaveText("Second block");
});

test("outdents a nested side block with Backspace at its start", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  const noteId = await side.getAttribute("data-side-block-id");
  await page.evaluate((id) => {
    const doc = window.__rivtoDemo.editor.getDocument();
    const note = doc.pluginData.getField<{ data: { rootBlockId: string } }>("editor_sides", [
      "nodes",
      id!,
    ])!;
    const parentId = doc.blocks.getChildIds(note.data.rootBlockId)[0]!;
    window.__rivtoDemo.editor.blocks.insertBlock(
      {
        id: crypto.randomUUID(),
        type: "paragraph",
        content: "Child",
        props: {},
        listProps: {},
        pluginData: {},
        children: [],
      },
      { parentId },
    );
  }, noteId);
  const child = side.getByRole("textbox", { name: "Markdown block content" }).nth(1);
  await child.click();
  await child.press("ControlOrMeta+Home");
  await page.keyboard.press("Backspace");
  await expect(side.locator("[data-side-block-card]")).toHaveCount(2);
  await expect(side.getByRole("textbox", { name: "Markdown block content" }).nth(1)).toHaveText(
    "Child",
  );
});

test("merges the next side writing block with Delete", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  await addSideBlock(page, side);
  const inputs = side.getByRole("textbox", { name: "Markdown block content" });
  const firstText = await inputs.first().textContent();
  await inputs.nth(1).fill("Next block");
  await inputs.first().click();
  await inputs.first().press("ControlOrMeta+End");
  await page.keyboard.press("Delete");
  await expect(side.locator("[data-side-block-card]")).toHaveCount(1);
  await expect(inputs.first()).toHaveText(`${firstText}Next block`);
});

test("deletes selected side text without changing the anchored page", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const today = page.locator('[data-journal-document="today"]');
  const pageContent = today.locator(".page-surface [data-block-content]").first();
  const before = await pageContent.textContent();
  const side = today.locator('[data-side-block-placement="left"]');
  const editor = side.getByRole("textbox", { name: "Markdown block content" });
  await page.evaluate(() => window.__rivtoDemo.editor.history.clear());
  await editor.click();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.press("Backspace");
  await expect(editor).toHaveText("");
  await expect(pageContent).toHaveText(before ?? "");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(editor).toHaveText("A note on the left.");
});
