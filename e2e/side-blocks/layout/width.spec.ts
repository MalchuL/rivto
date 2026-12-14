import { expect, test, type Locator, type Page } from "@playwright/test";
import type { SideBlockDemoWindow } from "../../fixtures/side-blocks/types";

/**
 * Reads a side-block association and its persisted width through the extension API.
 *
 * @param page - Browser page owning the active demo editor.
 * @param id - Stable side-block record identity.
 * @returns Persisted width and data, or undefined when the record is absent.
 */
async function readRecord(
  page: Page,
  id: string,
): Promise<{ readonly width?: number; readonly data: unknown } | undefined> {
  return page.evaluate((sideBlockId) => {
    const demo = (window as SideBlockDemoWindow).__rivtoDemo;
    return demo.sideNodeStore.getNode(sideBlockId);
  }, id);
}

/**
 * Returns the rendered width after layout observers and React settle.
 *
 * @param note - Positioned side-note item.
 * @returns Current border-box width in CSS pixels.
 */
async function renderedWidth(note: Locator): Promise<number> {
  return note.evaluate((element) => element.getBoundingClientRect().width);
}

for (const placement of ["left", "right"]) {
  test(`resizes, cancels and undoes the ${placement} note from its outer edge`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto("/");
    const note = page.locator(
      `[data-journal-document="today"] [data-side-block-placement="${placement}"]`,
    );
    const handle = note.getByRole("separator", { name: `Resize ${placement} side content` });
    await expect(note).toBeVisible();
    await expect(handle).toHaveAttribute("aria-valuenow", "220");
    await expect.poll(() => renderedWidth(note)).toBeCloseTo(220, 0);
    const noteId = (await note.getAttribute("data-side-block-id"))!;
    const initialData = (await readRecord(page, noteId))!.data;

    const noteBounds = (await note.boundingBox())!;
    const handleBounds = (await handle.boundingBox())!;
    if (placement === "left") {
      expect(Math.abs(handleBounds.x + handleBounds.width / 2 - noteBounds.x)).toBeLessThan(2);
    } else {
      expect(
        Math.abs(handleBounds.x + handleBounds.width / 2 - (noteBounds.x + noteBounds.width)),
      ).toBeLessThan(2);
    }

    const outward = placement === "left" ? -40 : 40;
    await page.mouse.move(
      handleBounds.x + handleBounds.width / 2,
      handleBounds.y + handleBounds.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      handleBounds.x + handleBounds.width / 2 + outward,
      handleBounds.y + handleBounds.height / 2,
    );
    await expect.poll(() => renderedWidth(note)).toBeCloseTo(260, 0);
    expect((await readRecord(page, noteId))!.width).toBeUndefined();
    await page.mouse.up();
    await expect.poll(async () => (await readRecord(page, noteId))?.width).toBe(260);
    expect((await readRecord(page, noteId))!.data).toEqual(initialData);

    await page.evaluate(() => (window as SideBlockDemoWindow).__rivtoDemo.editor.history.undo());
    await expect.poll(() => renderedWidth(note)).toBeCloseTo(220, 0);
    expect((await readRecord(page, noteId))!.width).toBeUndefined();

    const cancelBounds = (await handle.boundingBox())!;
    await handle.evaluate((element) => {
      const handleElement = element as HTMLElement;
      handleElement.addEventListener(
        "pointerdown",
        (event) => {
          handleElement.dataset.testPointerId = String(event.pointerId);
        },
        { once: true },
      );
    });
    await page.mouse.move(
      cancelBounds.x + cancelBounds.width / 2,
      cancelBounds.y + cancelBounds.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      cancelBounds.x + cancelBounds.width / 2 + outward / 2,
      cancelBounds.y + cancelBounds.height / 2,
    );
    await expect.poll(() => renderedWidth(note)).toBeCloseTo(240, 0);
    await handle.evaluate((element) => {
      const pointerId = Number((element as HTMLElement).dataset.testPointerId);
      element.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true, pointerId }));
    });
    await expect.poll(() => renderedWidth(note)).toBeCloseTo(220, 0);
    await page.mouse.up();
    expect((await readRecord(page, noteId))!.width).toBeUndefined();

    await handle.focus();
    await page.keyboard.press(placement === "left" ? "ArrowLeft" : "ArrowRight");
    await expect.poll(() => renderedWidth(note)).toBeCloseTo(230, 0);
    await expect.poll(async () => (await readRecord(page, noteId))?.width).toBe(230);
  });
}

test("keeps full and narrow notes on their host-defined layouts", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const fullId = await page.evaluate(() => {
    const demo = (window as SideBlockDemoWindow).__rivtoDemo;
    const document = demo.editor.getDocument();
    const { pageRootId } = demo.getSideBlockPage(document)!;
    return demo.createEditableSideBlock(demo.editor, {
      blockAnchorId: document.blocks.getChildIds(pageRootId)[0]!,
      type: "note",
      columnId: "after",
      width: 400,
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
  const leftHandle = left.getByRole("separator", { name: "Resize left side content" });
  const rightHandle = right.getByRole("separator", { name: "Resize right side content" });
  await expect.poll(() => renderedWidth(left)).toBeLessThan(220);
  await expect.poll(async () => (await left.boundingBox())?.x).toBeCloseTo(0, 0);
  await expect.poll(() => renderedWidth(right)).toBeCloseTo(220, 0);
  const constrainedWidth = await renderedWidth(left);
  await expect(leftHandle).toHaveAttribute("aria-valuenow", String(constrainedWidth));
  await expect(rightHandle).toHaveAttribute("aria-valuenow", "220");

  const leftId = (await left.getAttribute("data-side-block-id"))!;
  await leftHandle.focus();
  await page.keyboard.press("ArrowLeft");
  await expect.poll(() => renderedWidth(left)).toBeCloseTo(constrainedWidth, 5);
  expect((await readRecord(page, leftId))!.width).toBeUndefined();

  await rightHandle.focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => renderedWidth(right)).toBeCloseTo(230, 0);
});

/**
 * Adds a note to the same discussion column and block as an existing comment.
 *
 * @param id - Stable ID of the mounted comment in the demo's active document.
 * @returns The persisted identity of the newly created note.
 */
function addDiscussionNote(id: string): string {
  const demo = (window as SideBlockDemoWindow).__rivtoDemo;
  const [blockAnchorId] = Array.from(demo.sideNodeStore.getColumn("discussion").blocks).find(
    ([, nodes]) => nodes.some((node) => node.id === id),
  )!;
  return demo.createEditableSideBlock(demo.editor, {
    type: "note",
    columnId: "discussion",
    blockAnchorId,
    container: {
      type: "demo.side-note-container",
      children: [{ type: "paragraph", content: "Same column" }],
    },
  }).id;
}

test("persists individual comment and note widths in one shared column across Page remount", async ({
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
  await comment.getByRole("separator", { name: /Resize/ }).press("ArrowRight");
  await expect.poll(async () => (await readRecord(page, commentId))?.width).toBe(initial + 10);
  expect(await renderedWidth(note)).toBe(initial);
  expect((await readRecord(page, noteId))?.width).toBeUndefined();
  await note.getByRole("separator", { name: /Resize/ }).press("ArrowLeft");
  await expect.poll(async () => (await readRecord(page, noteId))?.width).toBe(initial - 10);
  await page.locator('[data-editor-mode="edgeless"]').click();
  await expect(note).toHaveCount(0);
  await page.locator('[data-editor-mode="block"]').click();
  await expect.poll(() => renderedWidth(note)).toBe(initial - 10);
  await expect.poll(() => renderedWidth(comment)).toBe(initial + 10);
  await expect.poll(discussionGap).toBeCloseTo(8, 0);
});
