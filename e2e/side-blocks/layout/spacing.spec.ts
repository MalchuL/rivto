/** Vertical reservations, flow and stacking across anchor rows and complete subtrees. */
import { expect, test, type Locator } from "@playwright/test";
import type { SideBlockDemoWindow } from "../../fixtures/side-blocks/demo-window";

/**
 * Grows the right note and checks that the next Page row moves below it.
 *
 * @param rightNote - Mounted note whose text control is enlarged to 240 CSS pixels.
 * @param following - Next authored row after the note anchor.
 * @returns Resolves once the row moves down and clears the note within one pixel.
 * @throws If the note fails to grow or the next row overlaps it.
 */
async function expectRightNoteGrowth(rightNote: Locator, following: Locator): Promise<void> {
  await rightNote
    .getByRole("textbox", { name: "Markdown block content" })
    .fill("A lightweight side note");
  const before = await following.boundingBox();
  await rightNote
    .getByRole("textbox", { name: "Markdown block content" })
    .evaluate((element: HTMLTextAreaElement) => {
      element.style.height = "240px";
    });
  await expect.poll(async () => (await rightNote.boundingBox())?.height).toBeGreaterThan(240);
  await expect
    .poll(async () => {
      const next = await following.boundingBox();
      const note = await rightNote.boundingBox();
      return next && note && before && next.y > before.y
        ? next.y - note.y - note.height
        : -Infinity;
    })
    .toBeGreaterThanOrEqual(-1);
}

test("reserves room for a growing right note and a full-width note", async ({ page }) => {
  await page.goto("/?sideBlocks=1");
  const journal = page.locator('[data-journal-document="today"]');
  const contents = journal.locator("[data-block-content]");
  const first = contents.first();
  const following = contents.nth(1);
  await first.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" /side");
  await page.locator('[data-slash-command="side-note.right"]').click();
  const rightNote = journal.locator("[data-side-note]");
  await expect(rightNote).toBeVisible();
  await expectRightNoteGrowth(rightNote, following);
  await rightNote.hover();
  await rightNote.getByRole("button", { name: "Delete note" }).click();
  await first.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" /full");
  await page.locator('[data-slash-command="side-note.full"]').click();
  const full = journal.locator('[data-side-block-placement="center"]');
  await expect(full).toBeVisible();
  await expect
    .poll(async () => {
      const item = await full.boundingBox();
      const next = await following.boundingBox();
      return item && next ? next.y - (item.y + item.height) : -Infinity;
    })
    .toBeGreaterThanOrEqual(-1);
  await full.locator("[data-side-note]").hover();
  await full.getByRole("button", { name: "Delete note" }).click();
  await expect(full).toHaveCount(0);
  const block = first.locator("xpath=ancestor::*[@data-block-id][1]");
  await expect
    .poll(() => block.evaluate((element: HTMLElement) => element.style.marginBottom))
    .toBe("");
});

test("a full-width flow item does not reserve vertical space", async ({ page }) => {
  await page.goto("/?test_features=1&sideBlocks=1");
  const today = page.locator('[data-journal-document="today"]');
  const following = today.locator("[data-block-content]").nth(1);
  await expect(following).toBeVisible();
  await page.getByRole("checkbox", { name: "Nesting lines" }).uncheck();
  const noteId = await page.evaluate(() => {
    const demo = (window as SideBlockDemoWindow).__rivtoDemo;
    const editor = demo.editor;
    const { pageRootId } = demo.getSideBlockPage(editor.getDocument())!;
    return demo.createEditableSideBlock(editor, {
      blockAnchorId: editor.blocks.getChildIds(pageRootId)[0]!,
      type: "note",
      columnId: "overlay",
      container: {
        type: "demo.side-note-container",
        children: [{ type: "paragraph", content: "Full-width flow" }],
      },
    }).id;
  });
  const note = today.locator(`[data-side-block-id="${noteId}"]`);
  const input = note.getByRole("textbox", { name: "Markdown block content" });
  await expect(note).toBeVisible();
  const before = await following.evaluate(
    (element) => element.getBoundingClientRect().top + window.scrollY,
  );
  await input.fill("Long note\n".repeat(16));
  await expect.poll(async () => (await note.boundingBox())?.height).toBeGreaterThan(240);
  const after = await following.evaluate(
    (element) => element.getBoundingClientRect().top + window.scrollY,
  );
  expect(Math.abs(after - before)).toBeLessThan(2);
  const inputBounds = (await input.boundingBox())!;
  const followingBounds = (await following.boundingBox())!;
  const x = Math.max(inputBounds.x, followingBounds.x) + 1;
  const y = Math.max(inputBounds.y, followingBounds.y) + 1;
  expect(x).toBeLessThan(
    Math.min(inputBounds.x + inputBounds.width, followingBounds.x + followingBounds.width),
  );
  expect(y).toBeLessThan(
    Math.min(inputBounds.y + inputBounds.height, followingBounds.y + followingBounds.height),
  );
  const followingText = await following.textContent();
  await page.mouse.click(x, y);
  await expect(input).toBeFocused();
  await page.keyboard.type("!");
  await expect(input).toContainText("!");
  await expect(following).toHaveText(followingText!);
});

/**
 * Creates an expanded parent with one child, a note anchored to the parent and a following sibling.
 *
 * @param placement - Position of the note relative to the expanded block.
 * @returns ID of the new parent in the demo page.
 */
function createParentWithNote(placement: "right" | "full"): string {
  const { editor, getSideBlockPage, createEditableSideBlock } = (window as SideBlockDemoWindow)
    .__rivtoDemo;
  const { pageRootId } = getSideBlockPage(editor.getDocument())!;
  const parent = editor.blocks.insertBlock(
    {
      type: "paragraph",
      content: "Parent",
      children: [{ type: "paragraph", content: "Child" }],
    },
    { parentId: pageRootId },
  );
  editor.blocks.insertBlock(
    { type: "paragraph", content: "Following sibling" },
    { parentId: pageRootId },
  );
  createEditableSideBlock(editor, {
    blockAnchorId: parent.id,
    type: "note",
    columnId: placement === "full" ? "after" : "right",
    container: {
      type: "demo.side-note-container",
      children: [{ type: "paragraph", content: "Note" }],
    },
  });
  return parent.id;
}

for (const placement of ["right", "full"] as const) {
  test(`reserves space after the complete subtree for a ${placement} note`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto("/?sideBlocks=1");
    const today = page.locator('[data-journal-document="today"]');
    await expect(today.locator(".page-surface [data-block-content]").first()).toBeVisible();
    const id = await page.evaluate(createParentWithNote, placement);
    const anchor = today.locator(`[data-block-id="${id}"]`).first();
    const row = anchor.locator(":scope > .rivto-block-row");
    const children = anchor.locator(":scope > .rivto-block-children");
    const note = today.locator("[data-side-block-id]");
    const following = today
      .getByText("Following sibling", { exact: true })
      .locator("xpath=ancestor::*[@data-block-id][1]");
    await expect(note).toBeVisible();
    await note.evaluate((item) => {
      item.style.height = "300px";
    });
    /**
     * Measures the gap between the following sibling and the tall card's bottom.
     *
     * @returns Signed gap in CSS pixels after the current layout pass.
     */
    const readFollowingGap = async () => {
      const next = (await following.boundingBox())!;
      const card = (await note.boundingBox())!;
      return next.y - card.y - card.height;
    };
    await row.evaluate((element) => {
      element.scrollIntoView({ block: "center", behavior: "instant" });
    });
    await expect(row).toBeInViewport({ ratio: 1 });
    await expect.poll(readFollowingGap).toBeCloseTo(4, 0);
    const bounds = (await row.boundingBox())!;
    expect((await children.boundingBox())!.y - bounds.y - bounds.height).toBeLessThan(10);
    if (placement === "full") {
      await expect
        .poll(async () => {
          const block = (await anchor.boundingBox())!;
          return (await note.boundingBox())!.y - block.y - block.height;
        })
        .toBeCloseTo(0, 0);
    }
    await row.locator("[data-collapse-toggle]").click();
    await expect(children).toBeHidden();
    await expect.poll(readFollowingGap).toBeCloseTo(4, 0);
  });
}

test("stacks multiple side blocks without overlap and reserves space for a later item", async ({
  page,
}) => {
  await page.goto("/?test_features=1&sideBlocks=1");
  const today = page.locator('[data-journal-document="today"]');
  await expect(today.locator("[data-block-content]").first()).toBeVisible();
  const noteIds = await page.evaluate(() => {
    const demo = (window as SideBlockDemoWindow).__rivtoDemo;
    const editor = demo.editor;
    const { pageRootId } = demo.getSideBlockPage(editor.getDocument())!;
    const blockAnchorId = editor.blocks.getChildIds(pageRootId)[0]!;
    return ["First", "Second"].map(
      (text) =>
        demo.createEditableSideBlock(editor, {
          blockAnchorId,
          type: "note",
          columnId: "right",
          container: {
            type: "demo.side-note-container",
            children: [{ type: "paragraph", content: text }],
          },
        }).id,
    );
  });
  const first = today.locator(`[data-side-block-id="${noteIds[0]}"]`);
  const second = today.locator(`[data-side-block-id="${noteIds[1]}"]`);
  await expect(first).toBeVisible();
  await expect(second).toBeVisible();
  await expect
    .poll(async () => {
      const left = await first.boundingBox();
      const right = await second.boundingBox();
      return left && right ? right.y - (left.y + left.height) : -Infinity;
    })
    .toBeGreaterThanOrEqual(0);
  const following = today.locator("[data-block-content]").nth(1);
  await expect
    .poll(async () => {
      const item = await second.boundingBox();
      const next = await following.boundingBox();
      return item && next ? next.y - (item.y + item.height) : -Infinity;
    })
    .toBeGreaterThanOrEqual(-1);
});

test("places side blocks attached to different anchors without overlap", async ({ page }) => {
  await page.goto("/?test_features=1&sideBlocks=1");
  const today = page.locator('[data-journal-document="today"]');
  await expect(today.locator("[data-block-content]").first()).toBeVisible();
  const noteIds = await page.evaluate(() => {
    const demo = (window as SideBlockDemoWindow).__rivtoDemo;
    const editor = demo.editor;
    const { pageRootId } = demo.getSideBlockPage(editor.getDocument())!;
    return editor.blocks
      .getChildIds(pageRootId)
      .slice(0, 2)
      .map(
        (blockAnchorId, index) =>
          demo.createEditableSideBlock(editor, {
            blockAnchorId,
            type: "note",
            columnId: "right",
            container: {
              type: "demo.side-note-container",
              children: [{ type: "paragraph", content: `distinct-${index}` }],
            },
          }).id,
      );
  });
  const first = today.locator(`[data-side-block-id="${noteIds[0]}"]`);
  const second = today.locator(`[data-side-block-id="${noteIds[1]}"]`);
  await expect(first).toBeVisible();
  await expect(second).toBeVisible();
  await expect
    .poll(async () => {
      const before = await first.boundingBox();
      const after = await second.boundingBox();
      return before && after ? after.y - before.y - before.height : -Infinity;
    })
    .toBeGreaterThanOrEqual(0);
});
