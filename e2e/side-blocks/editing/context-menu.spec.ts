/** Opening the shared menu and applying built-in actions to side cards and Page anchors. */
import { expect, test } from "@playwright/test";
import { addSideBlock } from "../../fixtures/side-blocks/gestures";
import type { SideBlockDemoWindow } from "../../fixtures/side-blocks/demo-window";

test("opens the shared block context menu for a side card", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  await side.locator("[data-side-block-card]").click({ button: "right" });
  await expect(page.getByRole("menu")).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Delete", exact: true })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Copy block embedding" })).toBeVisible();
  await page.getByRole("menuitem", { name: "Delete", exact: true }).click();
  await expect(side.locator("[data-side-block-card]")).toHaveCount(0);
  await expect(
    page.locator('[data-journal-document="today"] .page-surface [data-block-content]').first(),
  ).toBeVisible();
});

test("opens the side block context menu from the keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  const input = side.getByRole("textbox", { name: "Markdown block content" });
  await input.focus();
  for (const key of ["Shift+F10", "ContextMenu"]) {
    await page.keyboard.press(key);
    await expect(page.getByRole("menuitem", { name: "Delete", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(input).toBeFocused();
  }
});

test("does not intercept context-menu input inside an embedded document", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  const noteId = await side.getAttribute("data-side-block-id");
  await page.evaluate((id) => {
    const demo = (window as SideBlockDemoWindow).__rivtoDemo;
    const editor = demo.editor;
    const doc = editor.getDocument();
    const { pageRootId } = demo.getSideBlockPage(doc)!;
    const target = editor.blocks
      .getChildIds(pageRootId)
      .find((blockId) =>
        editor.blocks.getBlockNode(blockId)?.content.startsWith("A few plans for slowing down"),
      )!;
    const note = doc.pluginData.getField<{ data: { rootBlockId: string } }>("editor_sides", [
      "nodes",
      id!,
    ])!;
    const existing = doc.blocks.getChildIds(note.data.rootBlockId)[0]!;
    editor.blocks.removeBlock(existing);
    editor.blocks.insertBlock(
      { type: "embedding", props: { targetDocumentId: doc.id, targetBlockId: target } },
      { parentId: note.data.rootBlockId },
    );
  }, noteId);
  const embedded = side.getByRole("region", { name: "Block editor" });
  const input = embedded.getByRole("textbox", { name: "Markdown block content" }).first();
  await expect(input).toBeVisible();
  await input.click({ button: "right" });
  await expect(page.getByRole("menu")).toHaveCount(0);
  await input.focus();
  await page.keyboard.press("Shift+F10");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await embedded.locator(".block-handle").first().click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "Copy block embedding" })).toBeVisible();
});

test("copies and cuts a side block through its shared context menu", async ({
  page,
  context,
  browserName,
}) => {
  if (browserName === "chromium") {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  const before = await side.getByRole("textbox", { name: "Markdown block content" }).textContent();
  await side.locator("[data-side-block-card]").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Copy", exact: true }).click();
  await addSideBlock(page, side);
  await side.getByRole("textbox", { name: "Markdown block content" }).nth(1).click();
  await page.keyboard.press("ControlOrMeta+v");
  await expect(side.getByRole("textbox", { name: "Markdown block content" }).nth(1)).toHaveText(
    before!,
  );
  await side.locator("[data-side-block-card]").first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Cut", exact: true }).click();
  await expect(side.locator("[data-side-block-card]")).toHaveCount(1);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(side.locator("[data-side-block-card]")).toHaveCount(2);
});

test("converts a side block to a TODO from the shared context menu", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  await side.locator("[data-side-block-card]").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Convert to TODO item" }).click();
  const todo = side.locator('[data-block-type="todo-item"]');
  await expect(todo).toBeVisible();
  await todo.getByRole("button", { name: /Status: todo/ }).click();
  await expect(todo.getByRole("button", { name: /Status: doing/ })).toBeVisible();
});

test("collapses and expands a nested side subtree from its context menu", async ({ page }) => {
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
        content: "Nested note",
        props: {},
        listProps: {},
        pluginData: {},
        children: [],
      },
      { parentId },
    );
  }, noteId);
  const inputs = side.getByRole("textbox", { name: "Markdown block content" });
  await expect(inputs).toHaveCount(2);
  await inputs.first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Collapse subtree" }).click();
  await expect(inputs).toHaveCount(1);
  await inputs.first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Expand whole subtree" }).click();
  await expect(inputs).toHaveCount(2);
  await expect(inputs.nth(1)).toHaveText("Nested note");
});

/**
 * Reads current list settings on the first stored block of the note.
 *
 * @param id - Persisted note ID captured before opening its menu.
 * @returns The list properties, or undefined when the block is missing.
 */
function readFirstBlockListProps(id: string | null) {
  const doc = window.__rivtoDemo.editor.getDocument();
  const note = doc.pluginData.getField<{ data: { rootBlockId: string } }>("editor_sides", [
    "nodes",
    id!,
  ])!;
  return doc.blocks.getBlockNode(doc.blocks.getChildIds(note.data.rootBlockId)[0]!)?.listProps;
}

test("applies side context menu list and background properties", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  const noteId = await side.getAttribute("data-side-block-id");
  const card = side.locator("[data-side-block-card]");
  await card.click({ button: "right" });
  await page.getByRole("menuitem", { name: "List style" }).hover();
  await page.getByRole("menuitemcheckbox", { name: "Checkboxes" }).click();
  await expect
    .poll(() => page.evaluate(readFirstBlockListProps, noteId))
    .toMatchObject({ type: "checkbox" });
  await side.getByRole("checkbox", { name: /Mark block as complete/ }).click();
  await expect
    .poll(() => page.evaluate(readFirstBlockListProps, noteId))
    .toMatchObject({ type: "checkbox", checked: true });
  await card.click({ button: "right" });
  await page
    .getByRole("group", { name: "Block background" })
    .getByRole("button", { name: "red", exact: true })
    .click();
  await expect
    .poll(() => page.evaluate(readFirstBlockListProps, noteId))
    .toMatchObject({
      type: "checkbox",
      style: { background: { color: "#fcdddd" } },
    });
  const paragraph = side.locator('[data-block-type="paragraph"]');
  await expect(paragraph).toHaveAttribute("data-block-background", "#fcdddd");
  await side.getByRole("textbox", { name: "Markdown block content" }).click();
  await expect(paragraph).not.toHaveAttribute("data-block-selected", "true");
  await expect(paragraph).toHaveCSS("background-color", "rgb(252, 221, 221)");
  await card.click({ button: "right" });
  await page
    .getByRole("group", { name: "Block background" })
    .getByRole("button", { name: "No color", exact: true })
    .click();
  await expect
    .poll(() => page.evaluate(readFirstBlockListProps, noteId))
    .toMatchObject({
      type: "checkbox",
      style: { background: { color: "#00000000" } },
    });
  await side.getByRole("textbox", { name: "Markdown block content" }).click();
  await expect(paragraph).not.toHaveAttribute("data-block-selected", "true");
  await expect(paragraph).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
});

test("adds notes on either side from the block context menu", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/?sideBlocks=1");
  const today = page.locator('[data-journal-document="today"]');
  const anchor = today.locator("[data-block-id]").first();
  const blockAnchorId = await anchor.getAttribute("data-block-id");
  for (const placement of ["left", "right"]) {
    const notes = today.locator(`[data-side-block-placement="${placement}"]`);
    const before = await notes.count();
    const handle = anchor.locator(":scope > .rivto-block-row .block-handle");
    await handle.hover();
    await handle.click({ button: "right" });
    const leftAction = page.getByRole("menuitem", { name: "Add note to left" });
    const rightAction = page.getByRole("menuitem", { name: "Add note to right" });
    await expect(page.getByRole("menuitem", { name: "Copy block embedding" })).toBeVisible();
    await expect(page.getByRole("group", { name: "Block background" })).toBeVisible();
    await expect(leftAction.locator("xpath=preceding-sibling::*[1]")).toHaveAttribute(
      "role",
      "separator",
    );
    await expect(rightAction.locator("xpath=following-sibling::*[1]")).toHaveAttribute(
      "role",
      "separator",
    );
    await page.getByRole("menuitem", { name: `Add note to ${placement}` }).click();
    await expect(notes).toHaveCount(before + 1);
    await expect(
      notes.last().getByRole("textbox", { name: "Markdown block content" }),
    ).toBeVisible();
    const id = await notes.last().getAttribute("data-side-block-id");
    const savedAnchor = await page.evaluate(
      (noteId) =>
        window.__rivtoDemo.editor
          .getDocument()
          .pluginData.getField<{ id: string; blockAnchorId: string }[]>("editor_sides", "order")
          ?.find((item) => item.id === noteId)?.blockAnchorId,
      id,
    );
    expect(savedAnchor).toBe(blockAnchorId);
  }
});
