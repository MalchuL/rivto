/** Registered menu commands, nested target resolution, property processors and undo. */
import { expect, test } from "@playwright/test";

/**
 * Seeds a nested paragraph and registers update and deferred deletion actions.
 *
 * The actions stay registered for the lifetime of this isolated browser page.
 *
 * @param id - Persisted ID of the note whose first paragraph becomes the parent.
 * @returns Leaves both actions available on the nested target.
 * @throws If the note is missing or registration fails.
 */
function registerNestedTargetActions(id: string | null): void {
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
      content: "Nested target",
      props: {},
      listProps: {},
      pluginData: {},
      children: [],
    },
    { parentId },
  );
  window.__rivtoDemo.reactEditor.blockContextMenu.register({
    id: "test.nested-context-action",
    title: "Update target",
    execute: ({ reactPanel, blockId }) => {
      reactPanel.blocks.updateBlock(blockId, { content: "Changed target" });
    },
  });
  window.__rivtoDemo.reactEditor.blockContextMenu.register({
    id: "test.delete-after-context-close",
    title: "Delete after close",
    execute: async ({ reactPanel, blockId }) => {
      await Promise.resolve();
      reactPanel.blocks.removeBlock(blockId);
    },
  });
}

test("targets nested side blocks with dynamically registered context actions", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  const noteId = await side.getAttribute("data-side-block-id");
  await page.evaluate(registerNestedTargetActions, noteId);
  const inputs = side.getByRole("textbox", { name: "Markdown block content" });
  await expect(inputs).toHaveCount(2);
  await inputs.nth(1).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Update target" }).click();
  await expect(inputs.first()).toHaveText("A note on the left.");
  await expect(inputs.nth(1)).toHaveText("Changed target");
  await page.evaluate(() => window.__rivtoDemo.editor.history.clear());
  await inputs.nth(1).focus();
  await page.keyboard.press("Shift+F10");
  await page.getByRole("menuitem", { name: "Delete after close" }).click();
  await expect(inputs).toHaveCount(1);
  await expect(inputs.first()).toHaveText("A note on the left.");
  await expect(side.locator(".rivto-side-block-content")).toBeFocused();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(inputs.nth(1)).toHaveText("Changed target");
  await inputs.nth(1).focus();
  await page.keyboard.press("Shift+F10");
  await page.getByRole("menuitem", { name: "Delete", exact: true }).evaluate((item) => {
    (item as HTMLElement).click();
    document.querySelector<HTMLButtonElement>('[data-editor-mode="edgeless"]')!.focus();
  });
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
  await expect(page.locator('[data-editor-mode="edgeless"]')).toBeFocused();
  await page.evaluate(() => window.__rivtoDemo.editor.history.undo());
  await expect(inputs.nth(1)).toHaveText("Changed target");
  await inputs.nth(1).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Delete", exact: true }).evaluate((item) => {
    (item as HTMLElement).click();
    document.querySelector<HTMLButtonElement>('[data-editor-mode="edgeless"]')!.focus();
  });
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
  await expect(page.locator('[data-editor-mode="edgeless"]')).toBeFocused();
});

test("runs a registered clear action on a side subtree and undoes it", async ({ page }) => {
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
        content: "Child to clear",
        props: {},
        listProps: {},
        pluginData: {},
        children: [],
      },
      { parentId },
    );
    window.__rivtoDemo.reactEditor.blockContextMenu.register({
      id: "test.clear-subtree",
      title: "Clear subtree",
      execute: ({ reactPanel, blockId }) => reactPanel.blocks.clearBlock(blockId),
    });
    window.__rivtoDemo.editor.history.clear();
  }, noteId);
  const inputs = side.getByRole("textbox", { name: "Markdown block content" });
  await expect(inputs).toHaveCount(2);
  await inputs.first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Clear subtree" }).click();
  await expect(inputs).toHaveCount(1);
  await expect(inputs.first()).toHaveText("");
  await page.evaluate(() => window.__rivtoDemo.editor.history.undo());
  await expect(inputs).toHaveCount(2);
  await expect(inputs.nth(1)).toHaveText("Child to clear");
});

test("runs registered property processors for side context actions and undo", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  const noteId = await side.getAttribute("data-side-block-id");
  await page.evaluate(() => {
    window.__rivtoDemo.editor.blocks.registerProcessor({
      id: "test.side-context-processor",
      priority: 0,
      processor: (block) => ({
        ...block,
        props:
          typeof block.props?.value === "number"
            ? { ...block.props, value: Math.min(block.props.value, 10) }
            : block.props,
      }),
    });
    window.__rivtoDemo.reactEditor.blockContextMenu.register({
      id: "test.side-processed-property",
      title: "Set processed property",
      execute: ({ reactPanel, blockId }) => {
        reactPanel.blocks.updateBlock(blockId, { props: { value: 20 } });
      },
    });
    window.__rivtoDemo.editor.history.clear();
  });
  await side
    .getByRole("textbox", { name: "Markdown block content" })
    .first()
    .click({ button: "right" });
  await page.getByRole("menuitem", { name: "Set processed property" }).click();
  /**
   * Reads the first side block after property processing and undo.
   *
   * @returns Resolves to the stored value, or undefined when the property is absent.
   */
  const readProcessedValue = () =>
    page.evaluate((id) => {
      const doc = window.__rivtoDemo.editor.getDocument();
      const note = doc.pluginData.getField<{ data: { rootBlockId: string } }>("editor_sides", [
        "nodes",
        id!,
      ])!;
      return doc.blocks.getBlockNode(doc.blocks.getChildIds(note.data.rootBlockId)[0]!)?.props
        .value;
    }, noteId);
  await expect.poll(readProcessedValue).toBe(10);
  await page.evaluate(() => window.__rivtoDemo.editor.history.undo());
  await expect.poll(readProcessedValue).toBeUndefined();
});

test("targets the containing side block when its content has a block ID attribute", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  const noteId = await side.getAttribute("data-side-block-id");
  const rootId = await page.evaluate((id) => {
    const doc = window.__rivtoDemo.editor.getDocument();
    const note = doc.pluginData.getField<{ data: { rootBlockId: string } }>("editor_sides", [
      "nodes",
      id!,
    ])!;
    const rootId = doc.blocks.getChildIds(note.data.rootBlockId)[0]!;
    window.__rivtoDemo.editor.blocks.insertBlock(
      {
        id: crypto.randomUUID(),
        type: "paragraph",
        content: "Nested target",
        props: {},
        listProps: {},
        pluginData: {},
        children: [],
      },
      { parentId: rootId },
    );
    window.__rivtoDemo.reactEditor.blockContextMenu.register({
      id: "test.inner-attribute",
      title: "Update nested target",
      execute: ({ reactPanel, blockId }) => {
        reactPanel.blocks.updateBlock(blockId, { content: "Changed nested target" });
      },
    });
    return rootId;
  }, noteId);
  const inputs = side.getByRole("textbox", { name: "Markdown block content" });
  await expect(inputs).toHaveCount(2);
  await inputs.nth(1).evaluate((input, id) => {
    const child = document.createElement("span");
    child.dataset.blockId = id;
    child.dataset.testInner = "true";
    child.textContent = "Inner content";
    input.closest(".rivto-block")!.append(child);
  }, rootId);
  await side.locator("[data-test-inner]").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Update nested target" }).click();
  await expect(inputs.first()).toHaveText("A note on the left.");
  await expect(inputs.nth(1)).toHaveText("Changed nested target");
});
