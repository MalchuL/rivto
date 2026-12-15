/** Pointer moves across Page editor roots, including painted previews and undo. */
import { expect, test, type Page, type Locator } from "@playwright/test";
import type { SideBlockDemoWindow } from "../../fixtures/side-blocks/demo-window";

/**
 * Reads composited viewport pixels from one browser screenshot.
 *
 * @param page - Browser page whose current paint is sampled.
 * @param points - Integer viewport coordinates in CSS pixels.
 * @returns RGBA channels for each point in the supplied order.
 * @throws If the screenshot cannot be captured or decoded by the browser.
 */
async function readScreenshotPixels(
  page: Page,
  points: readonly { readonly x: number; readonly y: number }[],
): Promise<number[][]> {
  const png = await page.screenshot({ scale: "css", animations: "disabled" });
  return page.evaluate(
    async ({ source, samples }) => {
      const image = new Image();
      image.src = source;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext("2d")!;
      context.drawImage(image, 0, 0);
      return samples.map(({ x, y }) => Array.from(context.getImageData(x, y, 1, 1).data));
    },
    { source: `data:image/png;base64,${png.toString("base64")}`, samples: points },
  );
}

/**
 * Checks that the live drag preview paints over a side card without intercepting pointer hits.
 *
 * A solid test color makes the composited stacking result deterministic. The
 * underlying card must remain the native hit because the preview is non-interactive.
 *
 * @param page - Browser page with an active block drag.
 * @param target - Side card overlapped by the translated preview.
 * @returns Resolves after composited paint and hit order match the preview contract.
 * @throws If screenshot capture or decoding fails.
 */
async function expectDragPreviewAboveSideCard(page: Page, target: Locator): Promise<void> {
  const preview = page.locator(".rivto-block-drag-preview");
  await expect(preview).toBeVisible();
  await preview.evaluate((element) => {
    Object.assign((element as HTMLElement).style, {
      background: "rgb(255, 0, 255)",
      border: "0",
      boxShadow: "none",
      color: "rgb(255, 0, 255)",
      opacity: "1",
    });
  });
  const previewBox = (await preview.boundingBox())!;
  const targetBox = (await target.boundingBox())!;
  const overlap = {
    left: Math.max(previewBox.x, targetBox.x),
    top: Math.max(previewBox.y, targetBox.y),
    right: Math.min(previewBox.x + previewBox.width, targetBox.x + targetBox.width),
    bottom: Math.min(previewBox.y + previewBox.height, targetBox.y + targetBox.height),
  };
  expect(overlap.right - overlap.left).toBeGreaterThan(4);
  expect(overlap.bottom - overlap.top).toBeGreaterThan(4);
  const sample = {
    x: Math.floor((overlap.left + overlap.right) / 2),
    y: Math.floor((overlap.top + overlap.bottom) / 2),
  };
  expect(await readScreenshotPixels(page, [sample])).toEqual([[255, 0, 255, 255]]);
  expect(
    await page.evaluate(({ x, y }) => {
      const hit = document.elementFromPoint(x, y);
      return {
        preview: Boolean(hit?.closest(".rivto-block-drag-preview")),
        sideCard: Boolean(hit?.closest("[data-side-block-card]")),
      };
    }, sample),
  ).toEqual({ preview: false, sideCard: true });
}

/**
 * Checks that one destination-owned drop line paints above its target and below host chrome.
 *
 * Samples stay away from the pointer and drag preview. When requested, an inert
 * overlay covers the second half from beside the receiving root. Ownership is
 * checked after paint so a source-owned line fails on the visible defect first.
 *
 * @param page - Browser page with an active native block drag.
 * @param targetRoot - Receiving editor root that must own the line.
 * @param partiallyCovered - Whether host chrome should cover the line's second half.
 * @returns Resolves after paint and ownership match the receiving root.
 * @throws If screenshot capture or decoding fails.
 */
async function expectTargetRootDropLinePaint(
  page: Page,
  targetRoot: Locator,
  partiallyCovered = false,
): Promise<void> {
  const line = page.locator(".rivto-block-drop-line:visible");
  await expect(line).toHaveCount(1);
  const box = (await line.boundingBox())!;
  const color = await line.evaluate((element) =>
    getComputedStyle(element).backgroundColor.match(/\d+/g)!.map(Number),
  );
  if (partiallyCovered) {
    await targetRoot.evaluate((root, bounds) => {
      const overlay = document.createElement("div");
      overlay.dataset.testDropOverlay = "true";
      Object.assign(overlay.style, {
        position: "fixed",
        left: `${bounds.x + bounds.width / 2}px`,
        top: `${bounds.y - 1}px`,
        width: `${bounds.width / 2}px`,
        height: `${bounds.height + 2}px`,
        zIndex: "1",
        pointerEvents: "none",
        background: "rgb(255, 0, 255)",
      });
      root.parentElement!.append(overlay);
    }, box);
  }
  const y = Math.floor(box.y + box.height / 2);
  const points = [{ x: Math.floor(box.x + box.width / 4), y }];
  if (partiallyCovered) {
    points.push({ x: Math.floor(box.x + (box.width * 3) / 4), y });
  }
  const [visiblePixel, overlappedPixel] = await readScreenshotPixels(page, points);
  expect(visiblePixel).toEqual([...color.slice(0, 3), 255]);
  if (partiallyCovered) {
    expect(overlappedPixel).toEqual([255, 0, 255, 255]);
  }
  await expect(targetRoot.locator(":scope > .rivto-block-drop-line:visible")).toHaveCount(1);
  if (partiallyCovered) {
    await page.locator("[data-test-drop-overlay]").evaluate((overlay) => overlay.remove());
  }
}

test("moves a side block through Page into another note and restores it with undo", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const journal = page.locator('[data-journal-document="today"]');
  const left = journal.locator('[data-side-block-placement="left"]');
  const right = journal.locator('[data-side-block-placement="right"]');
  const main = journal.locator(".page-surface").first();
  const source = left.locator("[data-side-block-card]").first();
  const target = right.locator("[data-side-block-card]").first();
  const handle = source.locator(".block-handle").first();
  await handle.hover();
  const from = (await handle.boundingBox())!;
  const mainRow = (await main.locator(".rivto-block-row").first().boundingBox())!;
  const row = (await target.locator(".rivto-block-row").first().boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(mainRow.x + mainRow.width / 2, mainRow.y + 2, { steps: 10 });
  await expectTargetRootDropLinePaint(page, main, true);
  await page.mouse.move(row.x + row.width / 2, row.y + 2, { steps: 10 });
  await expect(page.locator(".rivto-block-drop-line:visible")).toHaveCount(1);
  await expectDragPreviewAboveSideCard(page, target);
  await page.mouse.up();
  await expect(left.locator("[data-side-block-card]")).toHaveCount(0);
  await expect(right.locator("[data-side-block-card]")).toHaveCount(2);
  await expect(right.locator("[data-side-block-card]").first()).toContainText(
    "A note on the left.",
  );
  await page.keyboard.press("ControlOrMeta+z");
  await expect(left.locator("[data-side-block-card]")).toHaveCount(1);
  await expect(right.locator("[data-side-block-card]")).toHaveCount(1);
});

test("moves a page block into a side note and restores it with undo", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const today = page.locator('[data-journal-document="today"]');
  const side = today.locator('[data-side-block-placement="left"]');
  await expect(side).toBeVisible();
  const ids = await page.evaluate(() => {
    const demo = (window as SideBlockDemoWindow).__rivtoDemo;
    const editor = demo.editor;
    const { pageRootId } = demo.getSideBlockPage(editor.getDocument())!;
    const noteId = document.querySelector<HTMLElement>(
      '[data-journal-document="today"] [data-side-block-placement="left"]',
    )!.dataset.sideBlockId;
    const note = editor
      .getDocument()
      .pluginData.getField<{ data: { rootBlockId: string } }>("editor_sides", ["nodes", noteId!])!;
    return {
      source: editor.blocks.getChildIds(pageRootId)[1]!,
      root: note.data.rootBlockId,
      pageRootId,
    };
  });
  const source = today.locator(`.page-surface [data-block-id="${ids.source}"]`).first();
  const handle = source.locator(":scope > .rivto-block-row .block-handle").first();
  await handle.hover();
  const from = (await handle.boundingBox())!;
  const targetCard = side.locator("[data-side-block-card]").first();
  const target = (await targetCard.locator(".rivto-block-row").first().boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x + target.width / 2, target.y + 2, { steps: 20 });
  await expectTargetRootDropLinePaint(page, side.locator(".rivto-side-block-content"));
  await expectDragPreviewAboveSideCard(page, targetCard);
  await page.mouse.up();
  await expect
    .poll(() => page.evaluate((id) => window.__rivtoDemo.editor.blocks.getParentId(id), ids.source))
    .toBe(ids.root);
  await page.keyboard.press("ControlOrMeta+z");
  await expect
    .poll(() => page.evaluate((id) => window.__rivtoDemo.editor.blocks.getParentId(id), ids.source))
    .toBe(ids.pageRootId);
});
