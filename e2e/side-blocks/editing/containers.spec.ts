/** Editing and expanding Bento, Kanban and Table layouts within the width of a side card. */
import { expect, test } from "@playwright/test";

/**
 * Inserts one writing block in the first Bento of the converted side note.
 *
 * @param id - Persisted ID of the note containing the board.
 * @returns Adds a tile that can receive text and context actions.
 * @throws If the fixture note or board is missing.
 */
function insertBentoTile(id: string | null): void {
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
      content: "Tile",
      props: {},
      listProps: {},
      pluginData: {},
      children: [],
    },
    { parentId },
  );
}

test("renders editable Bento children in a side card", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  const input = side.getByRole("textbox", { name: "Markdown block content" });
  await input.click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" /bento");
  await expect(page.locator('[data-slash-command="block.bento.insert"]')).toBeVisible();
  await page.keyboard.press("Enter");
  const board = side.locator('[data-block-type="bento"]');
  await expect(board).toBeVisible();
  const noteId = await side.getAttribute("data-side-block-id");
  await page.evaluate(insertBentoTile, noteId);
  await expect(board.locator(".rivto-bento-tile")).not.toHaveCount(0);
  const child = side.locator(".rivto-bento-tile").first().getByRole("textbox", {
    name: "Markdown block content",
  });
  await child.fill("Side tile content");
  await expect(child).toHaveText("Side tile content");
  await page.evaluate(() => {
    window.__rivtoDemo.reactEditor.blockContextMenu.register({
      id: "test.nested-side-action",
      title: "Update nested block",
      execute: ({ reactPanel, blockId }) => {
        reactPanel.blocks.updateBlock(blockId, { content: "Updated nested block" });
      },
    });
  });
  await child.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Update nested block" }).click();
  await expect(child).toHaveText("Updated nested block");
  await child.fill("Keyboard target");
  await page.keyboard.press("Shift+F10");
  await page.getByRole("menuitem", { name: "Update nested block" }).click();
  await expect(child).toHaveText("Updated nested block");
  await expect(board).toHaveAttribute("data-block-type", "bento");
});

test("adds the first child to an empty side Bento with the keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  await side.getByRole("textbox", { name: "Markdown block content" }).click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" /bento");
  await page.keyboard.press("Enter");
  const board = side.locator('[data-block-type="bento"]');
  await board.locator(".rivto-bento-summary").click({ modifiers: ["ControlOrMeta"] });
  await expect(board).toHaveAttribute("data-block-selected", "true");
  await page.keyboard.press("Enter");
  await expect(board.locator(".rivto-bento-tile")).toHaveCount(1);
  await expect(board.getByRole("textbox", { name: "Markdown block content" })).toBeFocused();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(board.locator(".rivto-bento-tile")).toHaveCount(0);
});

test("expands a side Bento and edits its existing child", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  const noteId = await side.getAttribute("data-side-block-id");
  await side.getByRole("textbox", { name: "Markdown block content" }).click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" /bento");
  await page.keyboard.press("Enter");
  const board = side.locator('[data-block-type="bento"]');
  await board.locator(".rivto-bento-summary").click({ modifiers: ["ControlOrMeta"] });
  await expect(board).toHaveAttribute("data-block-selected", "true");
  await page.keyboard.press("Enter");
  await board.getByRole("textbox", { name: "Markdown block content" }).fill("Before expansion");
  await board.getByRole("button", { name: "Expand Bento" }).click();
  const dialog = page.getByRole("dialog", { name: "Expanded Bento" });
  await expect(dialog).toBeVisible();
  const child = dialog.getByRole("textbox", { name: "Markdown block content" });
  await expect(child).toHaveText("Before expansion");
  await page.evaluate(() => window.__rivtoDemo.editor.history.clear());
  await child.fill("Edited in dialog");
  await expect
    .poll(() =>
      page.evaluate((id) => {
        const doc = window.__rivtoDemo.editor.getDocument();
        const note = doc.pluginData.getField<{ data: { rootBlockId: string } }>("editor_sides", [
          "nodes",
          id!,
        ])!;
        const board = doc.blocks.getChildIds(note.data.rootBlockId)[0]!;
        return doc.blocks.getBlockNode(doc.blocks.getChildIds(board)[0]!)?.content;
      }, noteId),
    )
    .toBe("Edited in dialog");
  await page.evaluate(() => window.__rivtoDemo.editor.history.undo());
  await expect(child).toHaveText("Before expansion");
  await page.evaluate(() => window.__rivtoDemo.editor.history.redo());
  await expect(child).toHaveText("Edited in dialog");
  await dialog.getByRole("button", { name: "Collapse Bento" }).click();
  await expect(board.getByRole("textbox", { name: "Markdown block content" })).toHaveText(
    "Edited in dialog",
  );
});

for (const label of ["Kanban", "Table"]) {
  test(`expands the registered ${label} layout from a side block`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto("/");
    const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
    await side.getByRole("textbox", { name: "Markdown block content" }).click();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.type(` /${label.toLowerCase()}`);
    await page.locator(`[data-slash-command="block.${label.toLowerCase()}.insert"]`).click();
    const block = side.locator(`[data-block-type="${label.toLowerCase()}"]`);
    const childCount = await block.locator("[data-block-id]").count();
    expect(childCount).toBeGreaterThan(0);
    await block.getByRole("button", { name: `Expand ${label}` }).click();
    const dialog = page.getByRole("dialog", { name: `Expanded ${label}` });
    await expect(dialog.locator(`[data-block-type="${label.toLowerCase()}"]`)).toBeVisible();
    await expect(dialog.locator("[data-block-id]")).toHaveCount(childCount + 1);
    await dialog.getByRole("button", { name: `Collapse ${label}` }).click();
    await expect(block).toBeVisible();
  });
}

test("adds a row in a side table using its registered control", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  await side.getByRole("textbox", { name: "Markdown block content" }).click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" /table");
  await page.locator('[data-slash-command="block.table.insert"]').click();
  const table = side.locator('[data-block-type="table"]');
  const rows = table.locator('[data-block-type="table-row"]');
  await expect(rows).toHaveCount(3);
  await rows.first().hover();
  await rows.first().getByRole("button", { name: "Add table row below" }).click();
  await expect(rows).toHaveCount(4);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(rows).toHaveCount(3);
});

for (const type of ["kanban", "table"]) {
  test(`converts a side block to ${type} with its registered child layout`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto("/");
    const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
    const input = side.getByRole("textbox", { name: "Markdown block content" });
    await input.click();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.type(` /${type}`);
    await expect(page.locator(`[data-slash-command="block.${type}.insert"]`)).toBeVisible();
    await page.locator(`[data-slash-command="block.${type}.insert"]`).click();
    const block = side.locator(`[data-block-type="${type}"]`);
    await expect(block).toBeVisible();
    await expect(block.locator("[data-block-id]").first()).toBeVisible();
  });
}
