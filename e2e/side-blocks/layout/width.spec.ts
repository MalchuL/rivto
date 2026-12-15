/** Host-defined widths and shared note and comment columns across Page remounts. */
import { expect, test, type Locator } from "@playwright/test";
import type { SideBlockDemoWindow } from "../../fixtures/side-blocks/demo-window";

/**
 * Reads the current rendered width so callers can poll while React and layout observers settle.
 *
 * @param note - Positioned side-note item.
 * @returns Current border-box width in CSS pixels.
 */
async function renderedWidth(note: Locator): Promise<number> {
  return note.evaluate((element) => element.getBoundingClientRect().width);
}

test("keeps full and narrow notes on their host-defined layouts", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const fullId = await page.evaluate(() => {
    const demo = (window as SideBlockDemoWindow).__rivtoDemo;
    const doc = demo.editor.getDocument();
    const { pageRootId } = demo.getSideBlockPage(doc)!;
    return demo.createEditableSideBlock(demo.editor, {
      blockAnchorId: doc.blocks.getChildIds(pageRootId)[0]!,
      type: "note",
      columnId: "after",
      container: {
        type: "demo.side-note-container",
        children: [{ type: "paragraph", content: "Full width" }],
      },
    }).id;
  });
  const editor = page.locator('[data-journal-document="today"] [data-side-layout]');
  const full = editor.locator(`[data-side-block-id="${fullId}"]`);
  await expect(full).toBeVisible();
  await expect(full.getByRole("separator", { name: /Resize/ })).toHaveCount(0);
  await expect
    .poll(async () => {
      const editorBounds = await editor.boundingBox();
      const fullBounds = await full.boundingBox();
      return editorBounds && fullBounds
        ? Math.abs(editorBounds.width - fullBounds.width)
        : Infinity;
    })
    .toBeLessThan(2);

  await page.setViewportSize({ width: 375, height: 900 });
  for (const placement of ["left", "right"]) {
    const note = page.locator(
      `[data-journal-document="today"] [data-side-block-placement="${placement}"]`,
    );
    await expect(note).toHaveCSS("width", "343px");
    await expect(
      note.getByRole("separator", { name: `Resize ${placement} side content` }),
    ).toBeHidden();
  }
});

test("uses each side's actual viewport space in an offset host", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  await page.locator(".journal-stack").evaluate((host) => {
    (host as HTMLElement).style.marginLeft = "200px";
    (host as HTMLElement).style.marginRight = "0";
    window.dispatchEvent(new Event("resize"));
  });
  const left = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  const right = page.locator('[data-journal-document="today"] [data-side-block-placement="right"]');
  await expect.poll(() => renderedWidth(left)).toBeLessThan(220);
  await expect.poll(async () => (await left.boundingBox())?.x).toBeCloseTo(0, 0);
  await expect.poll(() => renderedWidth(right)).toBeCloseTo(220, 0);
});

/**
 * Adds a note to the same discussion column and block as an existing comment.
 *
 * @param id - Stable ID of the mounted comment in the demo's active document.
 * @returns The persisted identity of the newly created note.
 */
function addDiscussionNote(id: string): string {
  const demo = (window as SideBlockDemoWindow).__rivtoDemo;
  const [blockAnchorId] = Array.from(demo.sideNodeStore.getColumn("right").blocks).find(
    ([, nodes]) => nodes.some((node) => node.id === id),
  )!;
  return demo.createEditableSideBlock(demo.editor, {
    type: "note",
    columnId: "right",
    blockAnchorId,
    container: {
      type: "demo.side-note-container",
      children: [{ type: "paragraph", content: "Same column" }],
    },
  }).id;
}

test("keeps configured comment and note widths in one shared column across Page remount", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/?sideBlocks=1");
  const today = page.locator('[data-journal-document="today"]');
  const content = today.locator(".page-surface [data-block-content]").first();
  await content.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" /comment");
  await page.locator('[data-slash-command="comment.create"]').click();
  const comment = today.locator("[data-side-block-id]").filter({
    has: page.locator("[data-comment-thread-id]"),
  });
  await expect(comment).toBeVisible();
  const commentId = (await comment.getAttribute("data-side-block-id"))!;
  const noteId = await page.evaluate(addDiscussionNote, commentId);
  const note = today.locator(`[data-side-block-id="${noteId}"]`);
  await expect(note).toBeVisible();
  /**
   * Measures the shared-column gap, preserving the original comment-first order.
   *
   * @returns Signed vertical distance in CSS pixels from the comment to the later note.
   */
  const discussionGap = async () => {
    const thread = (await comment.boundingBox())!;
    const card = (await note.boundingBox())!;
    return card.y - thread.y - thread.height;
  };
  await expect.poll(discussionGap).toBeCloseTo(8, 0);
  const initial = await renderedWidth(note);
  await expect(today.getByRole("separator", { name: /Resize .* side content/ })).toHaveCount(0);
  await page.locator('[data-editor-mode="edgeless"]').click();
  await expect(note).toHaveCount(0);
  await page.locator('[data-editor-mode="block"]').click();
  await expect.poll(() => renderedWidth(note)).toBe(initial);
  await expect.poll(() => renderedWidth(comment)).toBe(initial);
  await expect.poll(discussionGap).toBeCloseTo(8, 0);
});
