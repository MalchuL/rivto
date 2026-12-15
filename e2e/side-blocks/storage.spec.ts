/** Document containers, snapshot identity and undo for independently stored side notes. */
import { expect, test, type Locator, type Page } from "@playwright/test";
import { addSideBlock, deleteSideCard } from "../fixtures/side-blocks/gestures";
import type { SideBlockDemoWindow } from "../fixtures/side-blocks/demo-window";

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
      const note = doc.pluginData.getField<{ data: { rootBlockId: string } }>("editor_sides", [
        "nodes",
        id!,
      ])!;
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

/**
 * Grows the first paragraph, checks that the second moves down and restores the original text.
 *
 * @param cards - Rendered cards in the same note.
 * @param blocks - Markdown inputs in card order.
 * @param placement - Side used in both final paragraph texts.
 * @returns Resolves after the second card returns to its original position within one pixel.
 * @throws If the cards overlap or the first paragraph starts scrolling.
 */
async function expectCardReflow(cards: Locator, blocks: Locator, placement: string): Promise<void> {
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
}

/**
 * Checks both stored paragraphs and their identities after the note grows and shrinks.
 *
 * @param page - Browser page owning the edited document.
 * @param id - Side node ID read from the rendered note.
 * @param placement - Physical side used in the fixture text and column mapping.
 * @param originalId - First child ID captured before inserting the second paragraph.
 * @returns Resolves to the container ID and children for comparison with the exported snapshot.
 * @throws If the stored order, content or identity differs from the edited note.
 */
async function expectStoredParagraphs(
  page: Page,
  id: string | null,
  placement: string,
  originalId: string | undefined,
) {
  const saved = await page.evaluate((blockId) => {
    const doc = window.__rivtoDemo.editor.getDocument();
    const note = doc.pluginData.getField<{ data: { rootBlockId: string } }>("editor_sides", [
      "nodes",
      blockId!,
    ])!;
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
  return saved;
}

/**
 * Verifies the snapshot links the note to its column and the same children under the storage root.
 *
 * @param page - Browser page containing the edited note.
 * @param id - Side node ID used to look up the snapshot entry.
 * @param placement - Physical side determining the expected column.
 * @param saved - Container and children read directly from the live document.
 * @returns Resolves after checking the plugin data and the separate block subtree.
 * @throws If either snapshot representation differs from the live note.
 */
async function expectNoteSnapshot(
  page: Page,
  id: string | null,
  placement: string,
  saved: Awaited<ReturnType<typeof expectStoredParagraphs>>,
): Promise<void> {
  const snapshotData = await page.evaluate((blockId) => {
    const snapshot = window.__rivtoDemo.editor.getDocument().getSnapshot();
    const sides = snapshot.pluginData?.editor_sides as {
      nodes: Record<string, { data: unknown }>;
      order: { id: string; columnId: string }[];
    };
    return {
      data: sides.nodes[blockId!].data,
      columnId: sides.order.find((item) => item.id === blockId)?.columnId,
    };
  }, id);
  expect(snapshotData).toEqual({
    data: { rootBlockId: saved.rootBlockId },
    columnId: placement === "right" ? "right" : "left-notes",
  });
  const snapshotBlocks = await page.evaluate((rootId) => {
    const demo = (window as SideBlockDemoWindow).__rivtoDemo;
    const doc = demo.editor.getDocument();
    const { storageRootId } = demo.getSideBlockPage(doc)!;
    return doc
      .getSnapshot()
      .blocks.find((block) => block.id === storageRootId)
      ?.children.find((block) => block.id === rootId)?.children;
  }, saved.rootBlockId);
  expect(snapshotBlocks).toEqual(saved.blocks);
}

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
      const note = doc.pluginData.getField<{ data: { rootBlockId: string } }>("editor_sides", [
        "nodes",
        blockId!,
      ]);
      return note && doc.blocks.getChildIds(note.data.rootBlockId)[0];
    }, id);
    await addSideBlock(page, side);
    const blocks = side.getByRole("textbox", { name: "Markdown block content" });
    await expect(blocks).toHaveCount(2);
    await expectCardReflow(side.locator("[data-side-block-card]"), blocks, placement);
    const saved = await expectStoredParagraphs(page, id, placement, originalId);
    await expectNoteSnapshot(page, id, placement, saved);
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

test("treats side-block IDs and content kinds as data even when they match object prototype properties", async ({
  page,
}) => {
  await page.goto("/?test_features=1&sideBlocks=1");
  const today = page.locator('[data-journal-document="today"]');
  await expect(today.locator("[data-block-content]").first()).toBeVisible();
  await page.evaluate(() => {
    const demo = (window as SideBlockDemoWindow).__rivtoDemo;
    const editor = demo.editor;
    const { pageRootId, storageRootId } = demo.getSideBlockPage(editor.getDocument())!;
    const blockAnchorId = editor.blocks.getChildIds(pageRootId)[0]!;
    for (const [id, type] of [
      ["toString", "note"],
      ["unknown", "toString"],
    ]) {
      const rootBlockId = editor.blocks.insertBlock(
        {
          type: "demo.side-note-container",
          children: [{ type: "paragraph", content: "Example" }],
        },
        { parentId: storageRootId },
      ).id;
      demo.sideNodeStore.insert("right", blockAnchorId, 0, {
        id,
        type,
        data: { rootBlockId },
      });
    }
  });
  await expect(today.locator('[data-side-block-id="toString"]')).toBeVisible();
  await expect(today.locator('[data-side-block-id="unknown"]')).toHaveCount(0);
});
