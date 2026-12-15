/** Live processors, commands, block behaviors and extension cleanup in mounted side panels. */
import { expect, test } from "@playwright/test";
import { addSideBlock, deleteSideCard } from "../fixtures/side-blocks/gestures";
import type { SideBlockDemoWindow } from "../fixtures/side-blocks/demo-window";

test("applies registered creation processors when adding a side block", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  await page.evaluate(() => {
    window.__rivtoDemo.editor.blocks.registerProcessor({
      id: "test.side-creation",
      priority: 0,
      processor: (block) => ({ ...block, content: "Processed side block" }),
    });
  });
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  await addSideBlock(page, side);
  await expect(side.getByRole("textbox", { name: "Markdown block content" }).last()).toHaveText(
    "Processed side block",
  );
  const today = page.locator('[data-journal-document="today"]');
  await today
    .locator("[data-block-id]")
    .first()
    .locator(":scope > .rivto-block-row .block-handle")
    .click({ button: "right" });
  await page.getByRole("menuitem", { name: "Add note to right" }).click();
  await expect(
    today
      .locator('[data-side-block-placement="right"]')
      .last()
      .getByRole("textbox", { name: "Markdown block content" }),
  ).toHaveText("Processed side block");
});

test("shows a newly registered side-compatible slash command", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  await page.evaluate(() => {
    const editor = (window as SideBlockDemoWindow).__rivtoDemo.reactEditor;
    editor.slashCommands.register({
      id: "test.side-action",
      title: "Side action",
      execute: ({ reactPanel, blockId }) =>
        reactPanel.blocks.updateBlock(blockId, { content: "Updated dynamically" }),
    });
  });
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  const input = side.getByRole("textbox", { name: "Markdown block content" });
  await input.click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" /side");
  await expect(page.locator('[data-slash-command="test.side-action"]')).toBeVisible();
  await page.locator('[data-slash-command="test.side-action"]').click();
  await expect(input).toHaveText("Updated dynamically");
});

test("uses a block type registered after a side panel mounts", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const releaseBlock = await page.evaluateHandle(() => {
    return window.__rivtoDemo.reactEditor.blockTypes.register({
      definition: { type: "test.live-block", title: "Live block" },
      render: () => "Live block content",
      slashCommand: {
        id: "test.custom-live-command",
        title: "Live block",
        keywords: ["liveblock"],
      },
    });
  });
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  await side.getByRole("textbox", { name: "Markdown block content" }).click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" /liveblock");
  const command = page.locator('[data-slash-command="test.custom-live-command"]');
  await expect(command).toBeVisible();
  await command.click();
  await expect(side.getByText("Live block content")).toBeVisible();
  await addSideBlock(page, side);
  await side.getByRole("textbox", { name: "Markdown block content" }).click();
  await page.keyboard.type("/liveblock");
  await expect(command).toBeVisible();
  await releaseBlock.evaluate((release) => {
    release();
  });
  await expect(command).toHaveCount(0);
});

test("mounts and removes dynamically registered extension UI in a side panel", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  const removeUI = await page.evaluateHandle(() => {
    return window.__rivtoDemo.reactEditor.extensions.mount(() => "Dynamic extension UI");
  });
  await expect(side).toContainText("Dynamic extension UI");
  await removeUI.evaluate((release) => {
    release();
  });
  await expect(side).not.toContainText("Dynamic extension UI");
});

test("side card deletion respects dynamically registered block behavior", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  await addSideBlock(page, side);
  const cards = side.locator("[data-side-block-card]");
  await expect(cards).toHaveCount(2);
  const blockId = await cards
    .nth(1)
    .locator("[data-block-id]")
    .first()
    .getAttribute("data-block-id");
  const removePolicy = await page.evaluateHandle((id) => {
    return window.__rivtoDemo.reactEditor.blockBehaviors.register({
      isAvailable: (block) => block.id === id,
      onStructuralDelete: () => "rejected",
    });
  }, blockId);
  await deleteSideCard(page, cards.nth(1));
  await expect(cards).toHaveCount(2);
  await removePolicy.evaluate((release) => {
    release();
    window.__rivtoDemo.editor.history.clear();
  });
  await deleteSideCard(page, cards.nth(1));
  await expect(cards).toHaveCount(1);
  await expect(side.locator(".rivto-side-block-content")).toBeFocused();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(cards).toHaveCount(2);
});

test("renders existing nodes after Page registration and hides them on extension cleanup", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const today = page.locator('[data-journal-document="today"]');
  await expect(today.locator(".page-surface [data-block-content]").first()).toBeVisible();
  const id = await page.evaluate(() => {
    const demo = (window as SideBlockDemoWindow).__rivtoDemo;
    const { editor, getSideBlockPage, createEditableSideBlock } = demo;
    const pageRoot = getSideBlockPage(editor.getDocument())!.pageRootId;
    return createEditableSideBlock(editor, {
      columnId: "right",
      blockAnchorId: editor.blocks.getChildIds(pageRoot)[0]!,
      type: "test.runtime-note",
      container: { type: "demo.side-note-container", children: [] },
    }).id;
  });
  const card = today.getByText(`Mounted ${id}`, { exact: true });
  await expect(card).toHaveCount(0);
  const dispose = await page.evaluateHandle(() => {
    const { reactEditor, sideLayout } = (window as SideBlockDemoWindow).__rivtoDemo;
    return reactEditor.extensions.install({
      id: "test.runtime-notes",
      setup: () =>
        sideLayout.register({
          type: "test.runtime-note",
          render: ({ id }) => `Mounted ${id}`,
        }),
    });
  });
  await expect(card).toBeVisible();
  await expect(card).toHaveAttribute("data-side-block-id", id);
  await dispose.evaluate((remove) => remove());
  await expect(card).toHaveCount(0);
  expect(
    await page.evaluate(
      (id) => (window as SideBlockDemoWindow).__rivtoDemo.sideNodeStore.getNode(id)?.type,
      id,
    ),
  ).toBe("test.runtime-note");
});
