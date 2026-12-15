/** Alignment with the anchor row during layout, moves and virtualized remounts. */
import { expect, test } from "@playwright/test";
import { expectAligned } from "../../fixtures/side-blocks/layout";
import type { SideBlockDemoWindow } from "../../fixtures/side-blocks/demo-window";

/**
 * Creates separate three-child anchors for reserve and flow alignment checks.
 *
 * @returns Pairs of anchor and note IDs in reserve then flow order.
 * @throws If the prepared Page or either column is missing.
 */
function createReserveAndFlowNotes() {
  const demo = (window as SideBlockDemoWindow).__rivtoDemo;
  const editor = demo.editor;
  const { pageRootId } = demo.getSideBlockPage(editor.getDocument())!;
  return (["reserve", "flow"] as const).map((spacing, index) => {
    const anchor = editor.blocks.insertBlock(
      {
        type: "paragraph",
        content: `${spacing} anchor`,
        children: Array.from({ length: 3 }, (_, childIndex) => ({
          type: "paragraph",
          content: `${spacing} child ${childIndex}`,
        })),
      },
      { parentId: pageRootId },
    );
    const note = demo.createEditableSideBlock(editor, {
      blockAnchorId: anchor.id,
      type: "note",
      columnId: index === 0 ? "left" : "left-notes",
      container: {
        type: "demo.side-note-container",
        children: [{ type: "paragraph", content: `${spacing} note` }],
      },
    });
    return { blockAnchorId: anchor.id, noteId: note.id };
  });
}

test("centers isolated reserve and flow frames on their own anchor rows", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/?test_features=1&sideBlocks=1");
  const today = page.locator('[data-journal-document="today"]');
  await expect(today.locator("[data-block-content]").first()).toBeVisible();
  const fixtures = await page.evaluate(createReserveAndFlowNotes);

  for (const fixture of fixtures) {
    const anchor = today.locator(`[data-block-id="${fixture.blockAnchorId}"]`).first();
    const row = anchor.locator(":scope > .rivto-block-row");
    const note = today.locator(`[data-side-block-id="${fixture.noteId}"]`);
    await expect(note).toBeVisible();
    await expect
      .poll(async () => {
        const anchorBounds = await anchor.boundingBox();
        const rowBounds = await row.boundingBox();
        return anchorBounds && rowBounds ? anchorBounds.height - rowBounds.height : -Infinity;
      })
      .toBeGreaterThan(40);
    await expectAligned(anchor, note);
    if (fixture === fixtures[0]) {
      await expect
        .poll(async () => {
          const item = await note.boundingBox();
          const bounds = await row.boundingBox();
          const margin = await anchor.evaluate((element) => parseFloat(element.style.marginTop));
          return item && bounds ? margin - (bounds.y - item.y) : -Infinity;
        })
        .toBeGreaterThanOrEqual(-1);
    }
  }
});

test("centers the stock one-row note frame and visible card on its anchor row", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const today = page.locator('[data-journal-document="today"]');
  const anchor = today.locator("[data-block-id]").first();
  const note = today.locator('[data-side-block-placement="left"]');
  const card = note.locator("[data-side-block-card]");
  await expect(card).toHaveCount(1);
  await expectAligned(anchor, note);
  await expectAligned(anchor, card);
});

/**
 * Attaches a right note to the first authored row before moving that row.
 *
 * @returns IDs of the anchor, its following sibling and the created note.
 * @throws If the first row or the prepared Page is missing.
 */
function createNoteOnFirstAnchor() {
  const demo = (window as SideBlockDemoWindow).__rivtoDemo;
  const editor = demo.editor;
  const { pageRootId } = demo.getSideBlockPage(editor.getDocument())!;
  const [anchor, next] = editor.blocks.getChildIds(pageRootId);
  const note = demo.createEditableSideBlock(editor, {
    blockAnchorId: anchor!,
    type: "note",
    columnId: "right",
    container: {
      type: "demo.side-note-container",
      children: [{ type: "paragraph", content: "Move with anchor" }],
    },
  });
  return { anchor: anchor!, next: next!, noteId: note.id };
}

test("keeps side content attached when its anchor moves", async ({ page }) => {
  await page.goto("/?test_features=1&sideBlocks=1");
  const today = page.locator('[data-journal-document="today"]');
  await expect(today.locator("[data-block-content]").first()).toBeVisible();
  const ids = await page.evaluate(createNoteOnFirstAnchor);
  const anchor = today.locator(`[data-block-id="${ids.anchor}"]`).first();
  const note = today.locator(`[data-side-block-id="${ids.noteId}"]`);
  await expect(note).toBeVisible();
  await expectAligned(anchor, note, "top");
  const previousTop = (await anchor.boundingBox())!.y;
  await page.evaluate(({ anchor, next }) => {
    const editor = (window as SideBlockDemoWindow).__rivtoDemo.editor;
    editor.blocks.moveBlocks([anchor], next, "after");
  }, ids);
  await expect.poll(async () => (await anchor.boundingBox())?.y).not.toBe(previousTop);
  await expectAligned(anchor, note, "top");
  await expect
    .poll(async () => {
      const endpoint = await note
        .locator("[data-side-block-connector] path")
        .evaluate((path: SVGPathElement) => {
          const point = path.getPointAtLength(path.getTotalLength());
          const matrix = path.getScreenCTM()!;
          return {
            x: point.x * matrix.a + point.y * matrix.c + matrix.e,
            y: point.x * matrix.b + point.y * matrix.d + matrix.f,
          };
        });
      const row = await anchor.locator(":scope > .rivto-block-row").boundingBox();
      return row
        ? Math.hypot(endpoint.x - row.x - row.width, endpoint.y - row.y - row.height / 2)
        : Infinity;
    })
    .toBeLessThan(2);
  await page.setViewportSize({ width: 1000, height: 700 });
  await expect(note).toHaveCSS("position", "static");
  await page.setViewportSize({ width: 1050, height: 700 });
  await expectAligned(anchor, note, "top");
});

test("hides side content while a virtualized anchor is unmounted and restores it on return", async ({
  page,
}) => {
  await page.goto("/?test_features=1&sideBlocks=1");
  const today = page.locator('[data-journal-document="today"]');
  await expect(today.locator("[data-block-content]").first()).toBeVisible();
  const fixture = await page.evaluate(() => {
    const demo = (window as SideBlockDemoWindow).__rivtoDemo;
    const editor = demo.editor;
    const { pageRootId } = demo.getSideBlockPage(editor.getDocument())!;
    const pageRows = editor.blocks.getChildIds(pageRootId);
    const blockAnchorId = pageRows[0]!;
    let noteId = "";
    editor.history.batchUpdates(() => {
      let previous = pageRows.at(-1)!;
      for (let index = 0; index < 120; index += 1) {
        previous = editor.blocks.insertBlock(
          { type: "paragraph", content: `Virtual row ${index}` },
          editor.blocks.getInsertionDestinationAfter(previous),
        ).id;
      }
      noteId = demo.createEditableSideBlock(editor, {
        blockAnchorId,
        type: "note",
        columnId: "right",
        container: {
          type: "demo.side-note-container",
          children: [{ type: "paragraph", content: "virtual side note" }],
        },
      }).id;
    });
    return { blockAnchorId, noteId };
  });
  await page.getByRole("checkbox", { name: "Virtualize page" }).check();
  const anchor = today.locator(`[data-block-id="${fixture.blockAnchorId}"]`);
  const side = today.locator(`[data-side-block-id="${fixture.noteId}"]`);
  await anchor.scrollIntoViewIfNeeded();
  await expect(side).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(anchor).toHaveCount(0);
  await expect(side).toBeHidden();
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(anchor).toHaveCount(1);
  await expect(side).toBeVisible();
});
