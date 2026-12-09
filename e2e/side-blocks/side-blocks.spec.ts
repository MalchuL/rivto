/** Browser coverage for stored side notes and live extension registrations. */
import { expect, test } from "@playwright/test";
import { addSideBlock, deleteSideCard } from "../fixtures/side-blocks/side-block";
import type { SideBlockDemoWindow } from "../fixtures/side-blocks/types";

test("stores each side note in its own document container", async ({ page }) => {
  await page.goto("/");
  const notes = page.locator('[data-journal-document="today"] [data-side-block-id]');
  await expect(notes).toHaveCount(2);
  const ids = await notes.evaluateAll((elements) =>
    elements.map((element) => (element as HTMLElement).dataset.sideBlockId!),
  );
  const state = await page.evaluate((noteIds) => {
    const demo = (window as SideBlockDemoWindow).__rivtoDemo;
    const doc = demo.editor.getDocument();
    const roots = demo.getSideBlockPage(doc)!;
    return noteIds.map((id) => {
      const note = doc.pluginData.get<{ data: { rootBlockId: string } }>(
        `rivto.side-blocks.${id}`,
      )!;
      const root = doc.blocks.getBlock(note.data.rootBlockId)!;
      return {
        id: root.id,
        type: root.type,
        content: root.content,
        children: root.children.length,
        parentId: doc.blocks.getParentId(root.id),
        pageRootId: roots.pageRootId,
        storageRootId: roots.storageRootId,
      };
    });
  }, ids);
  expect(new Set(state.map((root) => root.id)).size).toBe(2);
  for (const root of state) {
    expect(root).toMatchObject({
      type: "demo.side-note-container",
      content: "",
      children: 1,
      parentId: root.storageRootId,
    });
    expect(root.parentId).not.toBe(root.pageRootId);
  }
});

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
  await page.evaluate(() => {
    const release = window.__rivtoDemo.reactEditor.blockTypes.register({
      definition: { type: "test.live-block", title: "Live block" },
      render: () => "Live block content",
      slashCommand: {
        id: "test.custom-live-command",
        title: "Live block",
        keywords: ["liveblock"],
      },
    });
    (window as unknown as { releaseLiveBlock: () => void }).releaseLiveBlock = release;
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
  await page.evaluate(() => {
    (window as unknown as { releaseLiveBlock: () => void }).releaseLiveBlock();
  });
  await expect(command).toHaveCount(0);
});

test("mounts and removes dynamically registered extension UI in a side panel", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  await page.evaluate(() => {
    const dispose = window.__rivtoDemo.reactEditor.extensions.mount(() => "Dynamic extension UI");
    (window as unknown as { releaseSideTestExtension: () => void }).releaseSideTestExtension =
      dispose;
  });
  await expect(side).toContainText("Dynamic extension UI");
  await page.evaluate(() => {
    (window as unknown as { releaseSideTestExtension: () => void }).releaseSideTestExtension();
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
  await page.evaluate((id) => {
    const dispose = window.__rivtoDemo.reactEditor.blockBehaviors.register({
      isAvailable: (block) => block.id === id,
      onStructuralDelete: () => "rejected",
    });
    (window as unknown as { releaseDeletePolicy: () => void }).releaseDeletePolicy = dispose;
  }, blockId);
  await deleteSideCard(page, cards.nth(1));
  await expect(cards).toHaveCount(2);
  await page.evaluate(() => {
    (window as unknown as { releaseDeletePolicy: () => void }).releaseDeletePolicy();
    window.__rivtoDemo.editor.history.clear();
  });
  await deleteSideCard(page, cards.nth(1));
  await expect(cards).toHaveCount(1);
  await expect(side.locator(".rivto-side-block-content")).toBeFocused();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(cards).toHaveCount(2);
});

test("adds and removes independent blocks on both sides without moving the page", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const today = page.locator('[data-journal-document="today"]');
  const content = today.locator(".page-surface [data-block-content]").first();
  await expect.poll(async () => (await content.boundingBox())?.height).toBeGreaterThan(30);
  const before = (await content.boundingBox())!;
  for (const placement of ["left", "right"]) {
    const side = today.locator(`[data-side-block-placement="${placement}"]`);
    const id = await side.getAttribute("data-side-block-id");
    const originalId = await page.evaluate((blockId) => {
      const doc = window.__rivtoDemo.editor.getDocument();
      const note = doc.pluginData.get<{ data: { rootBlockId: string } }>(
        `rivto.side-blocks.${blockId}`,
      );
      return note && doc.blocks.getChildIds(note.data.rootBlockId)[0];
    }, id);
    await addSideBlock(page, side);
    const blocks = side.getByRole("textbox", { name: "Markdown block content" });
    await expect(blocks).toHaveCount(2);
    const cards = side.locator("[data-side-block-card]");
    await expect(cards).toHaveCount(2);
    const firstCard = (await cards.first().boundingBox())!;
    const secondCard = (await cards.nth(1).boundingBox())!;
    expect(secondCard.y).toBeGreaterThanOrEqual(firstCard.y + firstCard.height);
    await blocks.nth(1).fill(`Second ${placement} block`);
    await blocks.first().fill("Long note\n".repeat(12));
    await expect
      .poll(() => blocks.first().evaluate((element) => element.scrollHeight - element.clientHeight))
      .toBeLessThanOrEqual(1);
    await expect
      .poll(async () => (await cards.nth(1).boundingBox())!.y)
      .toBeGreaterThan(secondCard.y);
    await blocks.first().fill(`A note on the ${placement}.`);
    await expect
      .poll(async () => (await cards.nth(1).boundingBox())!.y)
      .toBeLessThanOrEqual(secondCard.y + 1);
    const saved = await page.evaluate((blockId) => {
      const doc = window.__rivtoDemo.editor.getDocument();
      const note = doc.pluginData.get<{ data: { rootBlockId: string } }>(
        `rivto.side-blocks.${blockId}`,
      )!;
      return {
        rootBlockId: note.data.rootBlockId,
        blocks: doc.blocks.getBlock(note.data.rootBlockId)?.children,
      };
    }, id);
    expect(saved?.blocks).toEqual([
      {
        id: expect.any(String),
        type: "paragraph",
        content: `A note on the ${placement}.`,
        props: {},
        listProps: { type: "list", checked: false, collapsed: false },
        pluginData: {},
        children: [],
      },
      {
        id: expect.any(String),
        type: "paragraph",
        content: `Second ${placement} block`,
        props: {},
        listProps: { type: "list", checked: false, collapsed: false },
        pluginData: {},
        children: [],
      },
    ]);
    expect(saved!.blocks![0]!.id).not.toBe(saved!.blocks![1]!.id);
    expect(saved!.blocks![0]!.id).toBe(originalId);
    const snapshotData = await page.evaluate((blockId) => {
      const snapshot = window.__rivtoDemo.editor.getDocument().getSnapshot();
      return (snapshot.pluginData?.[`rivto.side-blocks.${blockId}`] as { data: unknown }).data;
    }, id);
    expect(snapshotData).toEqual({ rootBlockId: saved.rootBlockId });
    const snapshotBlocks = await page.evaluate((rootId) => {
      const demo = (window as SideBlockDemoWindow).__rivtoDemo;
      const document = demo.editor.getDocument();
      const { storageRootId } = demo.getSideBlockPage(document)!;
      return document
        .getSnapshot()
        .blocks.find((block) => block.id === storageRootId)
        ?.children.find((block) => block.id === rootId)?.children;
    }, saved.rootBlockId);
    expect(snapshotBlocks).toEqual(saved.blocks);
    await page.evaluate(() => window.__rivtoDemo.editor.history.clear());
    await deleteSideCard(page, side.locator("[data-side-block-card]").first());
    await expect(blocks).toHaveCount(1);
    await expect(blocks.first()).toHaveText(`Second ${placement} block`);
    await page.evaluate(() => window.__rivtoDemo.editor.history.undo());
    await expect(blocks).toHaveCount(2);
    await expect(blocks.first()).toHaveText(`A note on the ${placement}.`);
  }
  const after = (await content.boundingBox())!;
  expect({ x: after.x, y: after.y, width: after.width }).toEqual({
    x: before.x,
    y: before.y,
    width: before.width,
  });
});

test("mounts existing cards when an extension registers their type and unmounts on cleanup", async ({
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
      anchorId: editor.blocks.getChildIds(pageRoot)[0]!,
      type: "test.runtime-note",
      placement: "right",
      container: { type: "demo.side-note-container", children: [] },
    }).id;
  });
  const card = today.locator(`[data-side-block-id="${id}"]`);
  await expect(card).toHaveCount(0);
  const dispose = await page.evaluateHandle(() => {
    const { reactEditor, editorSideRegistry } = (window as SideBlockDemoWindow).__rivtoDemo;
    return reactEditor.extensions.install({
      id: "test.runtime-notes",
      setup: () =>
        editorSideRegistry.register({
          type: "test.runtime-note",
          render: () => "Registered after mounting",
          layout: { layers: ["notes", "comments"], offset: 40 },
        }),
    });
  });
  await expect(card).toHaveText("Registered after mounting");
  await expect(card).toHaveCSS("--rivto-side-block-offset", "40px");
  await dispose.evaluate((remove) => remove());
  await expect(card).toHaveCount(0);
});

test("treats side-block IDs and renderer types as data rather than object prototypes", async ({
  page,
}) => {
  await page.goto("/?test_features=1&sideBlocks=1");
  const today = page.locator('[data-journal-document="today"]');
  await expect(today.locator("[data-block-content]").first()).toBeVisible();
  await page.evaluate(() => {
    const demo = (window as SideBlockDemoWindow).__rivtoDemo;
    const editor = demo.editor;
    const { pageRootId, storageRootId } = demo.getSideBlockPage(editor.getDocument())!;
    const anchorId = editor.blocks.getChildIds(pageRootId)[0]!;
    for (const [id, type] of [
      ["__proto__", "note"],
      ["unknown", "toString"],
    ]) {
      const rootBlockId = editor.blocks.insertBlock(
        {
          type: "demo.side-note-container",
          children: [{ type: "paragraph", content: "Example" }],
        },
        { parentId: storageRootId },
      ).id;
      editor.getDocument().pluginData.set(`rivto.side-blocks.${id}`, {
        id,
        anchorId,
        anchorType: "block",
        type,
        spacing: "reserve",
        placement: "right",
        createdAt: 1,
        data: { rootBlockId },
      });
    }
  });
  await expect(today.locator('[data-side-block-id="__proto__"]')).toBeVisible();
  await expect(today.locator('[data-side-block-id="unknown"]')).toHaveCount(0);
});
