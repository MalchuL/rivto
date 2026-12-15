import { expect, test, type Locator, type Page } from "@playwright/test";
import type { DocumentEditorAPI } from "@chulane/rivto";
import { insertDemoPageBlock } from "./fixtures/demo-page";

interface DemoWindow extends Window {
  __rivtoDemo: { editor: DocumentEditorAPI };
}

test.use({
  viewport: { width: 1280, height: 1000 },
  launchOptions: {
    ignoreDefaultArgs: ["--hide-scrollbars"],
    firefoxUserPrefs: { "ui.useOverlayScrollbars": 0 },
  },
});

for (const scenario of [
  "Page viewport",
  "Page nested",
  "Edgeless viewport",
  "Edgeless marked nested",
] as const) {
  test(`can drag both scrollbars in the ${scenario}`, async ({ page }) => {
    const canvas = scenario.startsWith("Edgeless");
    const root = scenario.endsWith("viewport");
    const host = await mountScrollWidget(page, root, canvas);
    const iframe = host.locator("iframe");
    await iframe.scrollIntoViewIfNeeded();
    await expect(host.locator("[data-html-editor-pointer]").first()).toBeVisible();
    const scroller = iframe.contentFrame().locator(root ? "html" : "#scroller");
    const geometry = await scroller.evaluate((element, root) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return {
        x: root ? 0 : x,
        y: root ? 0 : y,
        width: root ? innerWidth : width,
        height: root ? innerHeight : height,
        clientWidth: element.clientWidth,
        clientHeight: element.clientHeight,
        frameWidth: innerWidth,
        frameHeight: innerHeight,
      };
    }, root);
    test.skip(
      geometry.width === geometry.clientWidth || geometry.height === geometry.clientHeight,
      "This browser session suppresses layout scrollbars",
    );
    const frameBox = (await iframe.boundingBox())!;
    const scaleX = frameBox.width / geometry.frameWidth;
    const scaleY = frameBox.height / geometry.frameHeight;
    const x = frameBox.x + geometry.x * scaleX;
    const y = frameBox.y + geometry.y * scaleY;
    const thumbX = x + ((geometry.clientWidth + geometry.width) / 2) * scaleX;
    const thumbY = y + ((geometry.clientHeight + geometry.height) / 2) * scaleY;
    const backgroundIsOwned = await page.evaluate(
      ({ x, y }) => document.elementFromPoint(x, y)?.hasAttribute("data-html-editor-pointer"),
      { x: x + 35 * scaleX, y: y + 35 * scaleY },
    );
    expect(backgroundIsOwned).toBe(true);
    if (root) {
      const edgeX = x + (geometry.clientWidth - 4) * scaleX;
      const trackY = y + 30 * scaleY;
      await expect
        .poll(() =>
          page.evaluate(
            ({ edgeX, thumbX, y }) =>
              [edgeX, thumbX].map((x) =>
                document.elementFromPoint(x, y)?.hasAttribute("data-html-editor-pointer"),
              ),
            { edgeX, thumbX, y: trackY },
          ),
        )
        .toEqual([true, false]);
    }
    await dragScrollbar(page, thumbX, y + 30 * scaleY, 0, 35 * scaleY);
    await expect.poll(() => scroller.evaluate((element) => element.scrollTop)).toBeGreaterThan(10);
    await dragScrollbar(page, x + 30 * scaleX, thumbY, 35 * scaleX, 0);
    await expect.poll(() => scroller.evaluate((element) => element.scrollLeft)).toBeGreaterThan(10);
    if (canvas) {
      expect((await iframe.boundingBox())?.x).toBe(frameBox.x);
    } else {
      await expect(host).not.toHaveAttribute("data-block-selected", "true");
    }
  });
}

/**
 * Mounts one oversized HTML widget with native scrollbars and visible editor background.
 *
 * @param page - Browser page running the Rivto demo.
 * @param root - Whether scrolling belongs to the iframe viewport.
 * @param canvas - Whether to mount in Edgeless with an explicit marker around the scroller.
 * @returns Locator for the inserted block or canvas element.
 */
async function mountScrollWidget(page: Page, root: boolean, canvas: boolean): Promise<Locator> {
  await page.goto("/");
  await page.waitForFunction(() => "__rivtoDemo" in window);
  const size = canvas ? "width:100%;height:100%" : "width:260px;height:160px";
  const scroller = `<div id="scroller" style="overflow:auto;${size}"><div style="width:650px;height:420px"></div></div>`;
  let content = scroller;
  if (root) {
    content =
      '<style>html{overflow:scroll}body{overflow:visible}</style><div style="width:1800px;height:1400px"><div data-rivto-drag-handle style="width:80px;height:80px"></div></div>';
  } else if (canvas) {
    content = `<div data-rivto-drag-handle style="${size}">${scroller}</div>`;
  }
  if (!canvas) {
    const { id } = await insertDemoPageBlock(page, { type: "html", content });
    return page.locator(`[data-block-id="${id}"]`);
  }
  const frame = { x: 4000, y: 80, width: 320, height: 200 };
  const id = await page.evaluate(
    ({ content, frame }) => {
      const { editor } = (window as unknown as DemoWindow).__rivtoDemo;
      return editor.elements.insertElement({
        type: "html",
        frame,
        zIndex: 999,
        props: { html: content },
      }).id;
    },
    { content, frame },
  );
  await page.locator('[data-editor-mode="edgeless"]').click();
  await page.locator(".edgeless-viewport").evaluate((root, frame) => {
    const zoom = Number(root.getAttribute("data-edgeless-zoom")) || 1;
    root.dispatchEvent(
      new WheelEvent("wheel", {
        bubbles: true,
        cancelable: true,
        deltaX: Number(root.getAttribute("data-edgeless-pan-x")) - (120 - frame.x * zoom),
        deltaY: Number(root.getAttribute("data-edgeless-pan-y")) - (180 - frame.y * zoom),
      }),
    );
  }, frame);
  return page.locator(`[data-edgeless-object-id="${id}"]`);
}

/**
 * Drags a native scrollbar thumb through the real browser mouse input.
 *
 * @param page - Browser page containing the iframe.
 * @param x - Thumb X coordinate in the host viewport.
 * @param y - Thumb Y coordinate in the host viewport.
 * @param dx - Horizontal distance in CSS pixels.
 * @param dy - Vertical distance in CSS pixels.
 * @returns The mouse button has been released.
 */
async function dragScrollbar(
  page: Page,
  x: number,
  y: number,
  dx: number,
  dy: number,
): Promise<void> {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 5 });
  await page.mouse.up();
}
