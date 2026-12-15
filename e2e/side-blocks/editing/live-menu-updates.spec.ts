/** Action presentation and live updates while the side context menu is open. */
import { expect, test } from "@playwright/test";

test("updates an open side context menu when actions are registered", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  const card = side.locator("[data-side-block-card]");
  await card.click({ button: "right" });
  await page.evaluate(() => {
    window.__rivtoDemo.reactEditor.blockContextMenu.register({
      id: "test.side-context-action",
      title: "Update side content",
      execute: ({ reactPanel, blockId }) => {
        reactPanel.blocks.updateBlock(blockId, { content: "Updated from context menu" });
      },
    });
  });
  await page.getByRole("menuitem", { name: "Update side content" }).click();
  await expect(side.getByRole("textbox", { name: "Markdown block content" })).toHaveText(
    "Updated from context menu",
  );
});

test("renders icon and destructive style supplied by a registered side action", async ({
  page,
}) => {
  await page.goto("/");
  await page.evaluate(() => {
    window.__rivtoDemo.reactEditor.blockContextMenu.register({
      id: "test.custom-presentation",
      title: "Custom destructive action",
      icon: () => "★",
      destructive: true,
      execute: () => {},
    });
  });
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  await side.locator("[data-side-block-card]").click({ button: "right" });
  const action = page.getByRole("menuitem", { name: "Custom destructive action" });
  await expect(action).toContainText("★");
  await expect(action).toHaveAttribute("data-variant", "destructive");
});

test("updates a registered menu action when the side collection revision changes", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  const noteId = await side.getAttribute("data-side-block-id");
  await page.evaluate(() => {
    let initial: number | undefined;
    window.__rivtoDemo.reactEditor.blockContextMenu.register({
      id: "test.side-revision-action",
      title: "Side collection changed",
      isAvailable: ({ reactPanel }) => {
        const current = reactPanel.blocks.revision;
        initial ??= current;
        return current > initial;
      },
      execute: () => {},
    });
  });
  await side.locator("[data-side-block-card]").click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "Side collection changed" })).toHaveCount(0);
  await page.evaluate((id) => {
    const doc = window.__rivtoDemo.editor.getDocument();
    const note = doc.pluginData.getField<{ data: { rootBlockId: string } }>("editor_sides", [
      "nodes",
      id!,
    ])!;
    const blockId = doc.blocks.getChildIds(note.data.rootBlockId)[0]!;
    window.__rivtoDemo.editor.blocks.updateBlock(blockId, { content: "Changed externally" });
  }, noteId);
  await expect(page.getByRole("menuitem", { name: "Side collection changed" })).toBeVisible();
});

test("updates an open side context menu when the target changes", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  const noteId = await side.getAttribute("data-side-block-id");
  await page.evaluate(() => {
    window.__rivtoDemo.reactEditor.blockContextMenu.register({
      id: "test.dynamic-availability",
      title: "Available after update",
      isAvailable: ({ reactPanel, blockId }) =>
        reactPanel.blocks.getBlockNode(blockId)?.content === "Ready",
      execute: () => {},
    });
  });
  await side.locator("[data-side-block-card]").click({ button: "right" });
  const action = page.getByRole("menuitem", { name: "Available after update" });
  await expect(action).toHaveCount(0);
  await page.evaluate((id) => {
    const doc = window.__rivtoDemo.editor.getDocument();
    const note = doc.pluginData.getField<{ data: { rootBlockId: string } }>("editor_sides", [
      "nodes",
      id!,
    ])!;
    const blockId = doc.blocks.getChildIds(note.data.rootBlockId)[0]!;
    window.__rivtoDemo.editor.blocks.updateBlock(blockId, { content: "Ready" });
  }, noteId);
  await expect(action).toBeVisible();
  await page.evaluate((id) => {
    const doc = window.__rivtoDemo.editor.getDocument();
    const note = doc.pluginData.getField<{ data: { rootBlockId: string } }>("editor_sides", [
      "nodes",
      id!,
    ])!;
    const blockId = doc.blocks.getChildIds(note.data.rootBlockId)[0]!;
    window.__rivtoDemo.editor.blocks.updateBlock(blockId, { content: "Not ready" });
  }, noteId);
  await expect(action).toHaveCount(0);
});

/**
 * Creates a child and registers an action available when its text becomes Ready.
 *
 * @param id - Persisted note ID whose first block owns the child.
 * @returns Installs the action for the lifetime of the test page.
 * @throws If the note is missing or registration fails.
 */
function registerChildAvailabilityAction(id: string | null): void {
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
      content: "Before",
      props: {},
      listProps: {},
      pluginData: {},
      children: [],
    },
    { parentId },
  );
  window.__rivtoDemo.reactEditor.blockContextMenu.register({
    id: "test.nested-availability",
    title: "Child is ready",
    isAvailable: ({ reactPanel, blockId }) => {
      const child = reactPanel.blocks.getChildIds(blockId)[0];
      return !!child && reactPanel.blocks.getBlockNode(child)?.content === "Ready";
    },
    execute: () => {},
  });
}

test("refreshes an open side context menu when a nested block changes", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  const noteId = await side.getAttribute("data-side-block-id");
  await page.evaluate(registerChildAvailabilityAction, noteId);
  await side
    .getByRole("textbox", { name: "Markdown block content" })
    .first()
    .click({ button: "right" });
  const action = page.getByRole("menuitem", { name: "Child is ready" });
  await expect(action).toHaveCount(0);
  await page.evaluate((id) => {
    const doc = window.__rivtoDemo.editor.getDocument();
    const note = doc.pluginData.getField<{ data: { rootBlockId: string } }>("editor_sides", [
      "nodes",
      id!,
    ])!;
    const parent = doc.blocks.getChildIds(note.data.rootBlockId)[0]!;
    const child = doc.blocks.getChildIds(parent)[0]!;
    window.__rivtoDemo.editor.blocks.updateBlock(child, { content: "Ready" });
  }, noteId);
  await expect(action).toBeVisible();
});
