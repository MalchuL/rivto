/** Context actions, target resolution and live menu updates for side blocks. */
import { expect, test } from "@playwright/test";
import { addSideBlock } from "../../fixtures/side-blocks/side-block";
import type { SideBlockDemoWindow } from "../../fixtures/side-blocks/types";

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

test("targets nested side blocks with dynamically registered context actions", async ({ page }) => {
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
      execute: ({ reactPanel, blockId }) =>
        reactPanel.blocks.updateBlock(blockId, { content: "Changed target" }),
    });
    window.__rivtoDemo.reactEditor.blockContextMenu.register({
      id: "test.delete-after-context-close",
      title: "Delete after close",
      execute: async ({ reactPanel, blockId }) => {
        await Promise.resolve();
        reactPanel.blocks.removeBlock(blockId);
      },
    });
  }, noteId);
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
      execute: ({ reactPanel, blockId }) =>
        reactPanel.blocks.updateBlock(blockId, { props: { value: 20 } }),
    });
    window.__rivtoDemo.editor.history.clear();
  });
  await side
    .getByRole("textbox", { name: "Markdown block content" })
    .first()
    .click({ button: "right" });
  await page.getByRole("menuitem", { name: "Set processed property" }).click();
  const value = () =>
    page.evaluate((id) => {
      const doc = window.__rivtoDemo.editor.getDocument();
      const note = doc.pluginData.getField<{ data: { rootBlockId: string } }>("editor_sides", [
        "nodes",
        id!,
      ])!;
      return doc.blocks.getBlockNode(doc.blocks.getChildIds(note.data.rootBlockId)[0]!)?.props
        .value;
    }, noteId);
  await expect.poll(value).toBe(10);
  await page.evaluate(() => window.__rivtoDemo.editor.history.undo());
  await expect.poll(value).toBeUndefined();
});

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
      execute: ({ reactPanel, blockId }) =>
        reactPanel.blocks.updateBlock(blockId, { content: "Updated from context menu" }),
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
    const document = window.__rivtoDemo.editor.getDocument();
    const note = document.pluginData.getField<{ data: { rootBlockId: string } }>("editor_sides", [
      "nodes",
      id!,
    ])!;
    const blockId = document.blocks.getChildIds(note.data.rootBlockId)[0]!;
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

test("refreshes an open side context menu when a nested block changes", async ({ page }) => {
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
  }, noteId);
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
      execute: ({ reactPanel, blockId }) =>
        reactPanel.blocks.updateBlock(blockId, { content: "Changed nested target" }),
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

test("applies side context menu list and background properties", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  const noteId = await side.getAttribute("data-side-block-id");
  const properties = () =>
    page.evaluate((id) => {
      const doc = window.__rivtoDemo.editor.getDocument();
      const note = doc.pluginData.getField<{ data: { rootBlockId: string } }>("editor_sides", [
        "nodes",
        id!,
      ])!;
      return doc.blocks.getBlockNode(doc.blocks.getChildIds(note.data.rootBlockId)[0]!)?.listProps;
    }, noteId);
  const card = side.locator("[data-side-block-card]");
  await card.click({ button: "right" });
  await page.getByRole("menuitem", { name: "List style" }).hover();
  await page.getByRole("menuitemcheckbox", { name: "Checkboxes" }).click();
  await expect.poll(properties).toMatchObject({ type: "checkbox" });
  await side.getByRole("checkbox", { name: /Mark block as complete/ }).click();
  await expect.poll(properties).toMatchObject({ type: "checkbox", checked: true });
  await card.click({ button: "right" });
  await page
    .getByRole("group", { name: "Block background" })
    .getByRole("button", { name: "red", exact: true })
    .click();
  await expect.poll(properties).toMatchObject({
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
  await expect.poll(properties).toMatchObject({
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
