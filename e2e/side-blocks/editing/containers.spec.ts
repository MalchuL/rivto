/** Editing and expanding nested container layouts within the width of a side card. */
import { expect, test } from "@playwright/test";
import { waitTwoFrames } from "../../fixtures/side-blocks/side-block";

/** Browser instrumentation for the column width observer regression. */
interface ColumnStyleWindow extends Window {
  /** Style reads targeting the measured columns host. */
  columnStyleReads: number;
  /** Observed size notifications during the test. */
  columnSizeChanges: number;
  /** Test-owned observer disconnected after measurement. */
  columnObserver: ResizeObserver;
  /** Original browser function restored after measurement. */
  originalGetComputedStyle: typeof window.getComputedStyle;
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
        content: "Tile",
        props: {},
        listProps: {},
        pluginData: {},
        children: [],
      },
      { parentId },
    );
  }, noteId);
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
      execute: ({ reactPanel, blockId }) =>
        reactPanel.blocks.updateBlock(blockId, { content: "Updated nested block" }),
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

test("edits both columns inside a narrow side card", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  await side.getByRole("textbox", { name: "Markdown block content" }).click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" /columns");
  await page.locator('[data-slash-command="block.columns.insert"]').click();
  const columns = side.locator('[data-block-type="columns-column"]');
  await expect(columns).toHaveCount(2);
  for (const [index, value] of ["First lane", "Second lane"].entries()) {
    const lane = columns.nth(index);
    const empty = lane.getByRole("button", { name: "Column", exact: true });
    await expect(empty).toBeVisible();
    await empty.click();
    const input = lane.getByRole("textbox", { name: "Markdown block content" });
    await expect(input).toBeVisible();
    await input.fill(value);
    await expect(input).toHaveText(value);
    await expect.poll(async () => (await input.boundingBox())?.width).toBeGreaterThanOrEqual(24);
    expect(await input.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
      true,
    );
    expect(await input.evaluate((element) => element.scrollHeight <= element.clientHeight)).toBe(
      true,
    );
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

for (const count of [3, 6]) {
  test(`keeps ${count} side columns editable without horizontal scrolling`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto("/");
    const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
    await side.getByRole("textbox", { name: "Markdown block content" }).click();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.type(" /columns");
    await page.locator('[data-slash-command="block.columns.insert"]').click();
    await side
      .locator('[data-block-type="columns"]')
      .getByRole("button", { name: "Columns settings" })
      .click();
    for (let index = 2; index < count; index += 1) {
      await page.getByRole("button", { name: "Add column" }).click();
    }
    await page.keyboard.press("Escape");
    const lanes = side.locator('[data-block-type="columns-column"]');
    await expect(lanes).toHaveCount(count);
    await expect(side.locator(".rivto-columns-children")).toHaveAttribute(
      "data-block-drop-axis",
      "vertical",
    );
    for (let index = 0; index < count; index += 1) {
      const value = `Lane ${index + 1}`;
      const lane = lanes.nth(index);
      await lane.getByRole("button", { name: "Column", exact: true }).click();
      const input = lane.getByRole("textbox", { name: "Markdown block content" });
      await expect.poll(async () => (await input.boundingBox())?.width).toBeGreaterThanOrEqual(80);
      await input.fill(value);
      await expect(input).toHaveText(value);
      expect(await input.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
        true,
      );
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  });
}

test("growing side-column text does not remeasure unchanged width", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  await side.getByRole("textbox", { name: "Markdown block content" }).click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" /columns");
  await page.locator('[data-slash-command="block.columns.insert"]').click();
  const lane = side.locator('[data-block-type="columns-column"]').first();
  await lane.getByRole("button", { name: "Column", exact: true }).click();
  const input = lane.getByRole("textbox", { name: "Markdown block content" });
  await waitTwoFrames(page);
  await page.evaluate(() => {
    const tracked = document.querySelector(
      '[data-journal-document="today"] [data-side-block-placement="left"] .rivto-columns-children',
    );
    const original = window.getComputedStyle;
    const state = window as ColumnStyleWindow;
    state.columnStyleReads = 0;
    state.columnSizeChanges = 0;
    state.columnObserver = new ResizeObserver(() => {
      state.columnSizeChanges += 1;
    });
    state.columnObserver.observe(tracked!);
    state.originalGetComputedStyle = original;
    window.getComputedStyle = (element, pseudo) => {
      if (element === tracked) {
        state.columnStyleReads += 1;
      }
      return original.call(window, element, pseudo);
    };
  });
  for (const value of ["short", "long line ".repeat(25).trim()]) {
    await input.fill(value);
    await expect(input).toHaveText(value);
    await waitTwoFrames(page);
  }
  const reads = await page.evaluate(() => {
    const state = window as ColumnStyleWindow;
    window.getComputedStyle = state.originalGetComputedStyle;
    state.columnObserver.disconnect();
    return { reads: state.columnStyleReads, sizeChanges: state.columnSizeChanges };
  });
  expect(reads.sizeChanges).toBeGreaterThan(0);
  expect(reads.reads).toBeLessThanOrEqual(1);
});

test("removes a side column without losing its nested blocks", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  const noteId = await side.getAttribute("data-side-block-id");
  const documentRoots = await page.evaluate(() => window.__rivtoDemo.editor.blocks.getRootIds());
  await side.getByRole("textbox", { name: "Markdown block content" }).click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" /columns");
  await page.locator('[data-slash-command="block.columns.insert"]').click();
  const board = side.locator('[data-block-type="columns"]');
  const columns = board.locator('[data-block-type="columns-column"]');
  await expect(columns).toHaveCount(2);
  await page.evaluate((id) => {
    const doc = window.__rivtoDemo.editor.getDocument();
    const note = doc.pluginData.getField<{ data: { rootBlockId: string } }>("editor_sides", [
      "nodes",
      id!,
    ])!;
    const boardId = doc.blocks.getChildIds(note.data.rootBlockId)[0]!;
    const parentId = doc.blocks.getChildIds(boardId)[1]!;
    window.__rivtoDemo.editor.blocks.insertBlock(
      {
        id: crypto.randomUUID(),
        type: "paragraph",
        content: "Keep this",
        props: {},
        listProps: {},
        pluginData: {},
        children: [],
      },
      { parentId },
    );
  }, noteId);
  await expect(columns.nth(1)).toContainText("Keep this");
  await page.evaluate(() => window.__rivtoDemo.editor.history.clear());
  await board.getByRole("button", { name: "Columns settings" }).click();
  await page.getByRole("button", { name: "Remove column" }).click();
  await expect(columns).toHaveCount(1);
  await expect(columns.first()).toContainText("Keep this");
  expect(await page.evaluate(() => window.__rivtoDemo.editor.blocks.getRootIds())).toEqual(
    documentRoots,
  );
  await page.evaluate(() => window.__rivtoDemo.editor.history.undo());
  await expect(columns).toHaveCount(2);
  await expect(columns.nth(1)).toContainText("Keep this");
});
