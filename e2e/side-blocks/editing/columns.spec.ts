/** Editing, measuring and removing nested columns inside narrow side cards. */
import { expect, test } from "@playwright/test";
import { waitTwoFrames } from "../../fixtures/side-blocks/layout";

/** Browser instrumentation for the column width observer regression. */
type ColumnStyleWindow = typeof window & {
  /** Style reads targeting the measured columns host. */
  columnStyleReads: number;
  /** Observed size notifications during the test. */
  columnSizeChanges: number;
  /** Test-owned observer disconnected after measurement. */
  columnObserver: ResizeObserver;
  /** Original browser function restored after measurement. */
  originalGetComputedStyle: typeof window.getComputedStyle;
};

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
