import { expect, test, type Page } from "@playwright/test";
import type { DocumentEditorAPI } from "@chulane/rivto";
import { showCanvasCard } from "./fixtures/canvas-card";

/** Demo state observed by the height regression cases. */
interface DemoWindow extends Window {
  __rivtoDemo: { editor: DocumentEditorAPI };
  htmlFrameHeights: number[];
}

/** HTML block locator shared by the height regression cases. */
const WIDGET = '[data-journal-document="today"] [data-block-id="height-widget"]';

test("HTML measures offscreen before a pending image loads with windowing disabled", async ({
  page,
}) => {
  test.setTimeout(45_000);
  const gate = Promise.withResolvers<void>();
  const imagePath = "/offscreen-widget-image.svg";
  await page.route(`**${imagePath}`, async (route) => {
    await gate.promise;
    await route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg"/>',
    });
  });
  await page.goto("/?test_features=1&repeat=200");
  const today = page.locator('[data-journal-document="today"]');
  await expect(today.locator('[data-virtualized="false"]').first()).toBeAttached();
  try {
    const imageRequest = page.waitForRequest((request) => request.url().endsWith(imagePath));
    await page.evaluate((imagePath) => {
      const { blocks } = (window as unknown as DemoWindow).__rivtoDemo.editor;
      blocks.insertBlock(
        {
          id: "height-widget",
          type: "html",
          content: `<main style="height:465px">Widget<img hidden src="${imagePath}"></main>`,
        },
        blocks.getInsertionDestinationAfter(blocks.getRootIds().at(-1)),
      );
    }, imagePath);
    await imageRequest;
    const iframe = page.locator(`${WIDGET} iframe`);
    expect(await iframe.evaluate((frame) => frame.getBoundingClientRect().top)).toBeGreaterThan(
      page.viewportSize()!.height,
    );
    await expect(iframe).toHaveCSS("height", "465px");
    await iframe.evaluate((frame) => frame.scrollIntoView({ block: "center" }));
    await expect(iframe).toHaveCSS("height", "465px");
  } finally {
    gate.resolve();
  }
});

for (const repeat of [0, 200]) {
  test(`HTML reuses its size after windowing, repeat=${repeat}`, async ({ page }) => {
    test.setTimeout(90_000);
    await openHeightFixture(page, repeat);
    const iframe = page.locator(`${WIDGET} iframe`);
    const neighbor = page.locator('[data-journal-document="today"] [data-block-id="height-next"]');
    await neighbor.evaluate((element) => {
      element.scrollIntoView({ block: "start" });
      window.scrollBy(0, -150);
    });
    const toggle = page.getByRole("checkbox", { name: "Virtualize page", exact: true });
    await toggle.evaluate((element) => element.focus({ preventScroll: true }));
    await page.keyboard.press("Space");
    await expect(
      page.locator('[data-journal-document="today"] [data-virtualized="true"]').first(),
    ).toBeAttached();
    const before = (await neighbor.boundingBox())!.y;
    const offset = await page.evaluate(() => scrollY);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(iframe).toHaveCount(0);
    await page.evaluate((offset) => window.scrollTo(0, offset), offset);
    await iframe.contentFrame().locator("main").waitFor();
    await expect(iframe).toHaveCSS("height", "500px");
    await expect.poll(async () => (await neighbor.boundingBox())?.y).toBeCloseTo(before, 0);
    expect(await page.evaluate(() => (window as unknown as DemoWindow).htmlFrameHeights)).toEqual([
      500,
    ]);
  });
}

test("HTML retains height throughout indent, outdent and same-list move", async ({ page }) => {
  await openHeightFixture(page, 0);
  const widget = page.locator(WIDGET);
  const iframe = widget.locator("iframe");
  const nested = page.locator('[data-block-id="height-parent"] [data-block-id="height-widget"]');
  await widget
    .locator("[data-html-editor-pointer]")
    .first()
    .click({ modifiers: ["Control"] });
  await expect(widget).toHaveAttribute("data-block-selected", "true");
  await page.keyboard.press("Tab");
  await expect(nested).toBeAttached();
  await expect(iframe).toHaveCSS("height", "500px");
  await page.keyboard.press("Shift+Tab");
  await expect(nested).toHaveCount(0);
  await page.keyboard.press("Alt+Shift+ArrowDown");
  await expect
    .poll(() =>
      page.evaluate(() => {
        const ids = (window as unknown as DemoWindow).__rivtoDemo.editor.blocks.getRootIds();
        return ids.indexOf("height-widget") > ids.indexOf("height-next");
      }),
    )
    .toBe(true);
  await iframe.contentFrame().locator("main").waitFor();
  await expect(iframe).toHaveCSS("height", "500px");
  expect(await page.evaluate(() => (window as unknown as DemoWindow).htmlFrameHeights)).toEqual([
    500,
  ]);
});

for (const type of ["bento", "kanban"] as const) {
  test(`HTML remeasures at its new width after moving into ${type}`, async ({ page }) => {
    await openHeightFixture(page, 0);
    const iframe = page.locator(`${WIDGET} iframe`);
    const before = (await iframe.boundingBox())!.width;
    await page.evaluate((type) => {
      const { blocks } = (window as unknown as DemoWindow).__rivtoDemo.editor;
      blocks.insertBlock(
        {
          id: "height-destination",
          type,
          children: type === "kanban" ? [{ id: "height-lane", type: "kanban-column" }] : [],
        },
        blocks.getInsertionDestinationAfter("height-next"),
      );
      blocks.moveBlock(
        "height-widget",
        type === "bento" ? "height-destination" : "height-lane",
        "inside",
      );
    }, type);
    await expect(iframe).toHaveCSS("height", "620px");
    expect((await iframe.boundingBox())!.width).toBeLessThan(before);
    expect(await page.evaluate(() => (window as unknown as DemoWindow).htmlFrameHeights)).toEqual([
      500, 620,
    ]);
  });
}

test("HTML remeasures the same iframe as its viewport narrows and widens", async ({ page }) => {
  await openHeightFixture(page, 0);
  const iframe = page.locator(`${WIDGET} iframe`);
  const source = (await iframe.getAttribute("srcdoc"))!;
  const wideViewport = page.viewportSize()!;
  const wideFrame = (await iframe.boundingBox())!.width;
  await page.setViewportSize({ ...wideViewport, width: 420 });
  await expect(iframe).toHaveCSS("height", "620px");
  expect((await iframe.boundingBox())!.width).toBeLessThan(wideFrame);
  await page.setViewportSize(wideViewport);
  await expect(iframe).toHaveCSS("height", "500px");
  expect((await iframe.boundingBox())!.width).toBeCloseTo(wideFrame, 0);
  await expect(iframe).toHaveAttribute("srcdoc", source);
  expect(await page.evaluate(() => (window as unknown as DemoWindow).htmlFrameHeights)).toEqual([
    500, 620, 500,
  ]);
});

test("a draft measures independently and closing it restores the live block height", async ({
  page,
}) => {
  const gate = Promise.withResolvers<void>();
  let holdMeasurement = false;
  await page.route("**/height-widget-gate.js", async (route) => {
    if (holdMeasurement) {
      await gate.promise;
    }
    await route.fulfill({ contentType: "application/javascript", body: "void 0;" });
  });
  await openHeightFixture(page, 0, '<script src="/height-widget-gate.js"></script>');
  const widget = page.locator(WIDGET);
  await widget.hover();
  await widget.getByRole("button", { name: "Edit HTML" }).click();
  await widget
    .getByRole("textbox", { name: "HTML source" })
    .fill('<main style="height:250px">Draft</main>');
  await widget.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(widget.getByLabel("HTML widget preview", { exact: true })).toHaveCSS(
    "height",
    "250px",
  );
  holdMeasurement = true;
  try {
    await widget.getByRole("button", { name: "Close", exact: true }).click();
    await expect(widget.getByLabel("HTML widget", { exact: true })).toHaveCSS("height", "500px");
  } finally {
    gate.resolve();
  }
});

test("a live HTML block remeasures its content in an Edgeless card", async ({ page }) => {
  await openHeightFixture(
    page,
    0,
    "<button data-rivto-interactive style=\"position:absolute;top:36px;left:36px\" onclick=\"document.querySelector('main').style.height='240px';this.remove()\">Shrink widget</button>",
  );
  await showCanvasCard(page, ["height-widget"]);
  const iframe = page.locator('[data-edgeless-object-id] [data-block-id="height-widget"] iframe');
  await expect(iframe).toHaveCSS("height", "500px");
  await iframe.contentFrame().getByRole("button", { name: "Shrink widget" }).click();
  await expect(iframe).toHaveCSS("height", "240px");
});

test("HTML measures the content width of an iframe with host padding", async ({ page }) => {
  await openHeightFixture(page, 0);
  const iframe = page.locator(`${WIDGET} iframe`);
  const style = await page.addStyleTag({
    content: `${WIDGET} iframe { box-sizing: border-box; width: 450px; padding-inline: 9px 16px; }`,
  });
  // Only the 425px content box crosses the widget's 430px media breakpoint.
  await expect(iframe).toHaveCSS("height", "620px");
  await style.evaluate((element) => element.remove());
  await expect(iframe).toHaveCSS("height", "500px");
});

test("HTML tracks height when the widget stops DOMContentLoaded propagation", async ({ page }) => {
  await openHeightFixture(
    page,
    0,
    '<script>document.addEventListener("DOMContentLoaded", event => event.stopPropagation())</script>',
  );
  const iframe = page.locator(`${WIDGET} iframe`);
  await iframe
    .contentFrame()
    .locator("main")
    .evaluate((main) => {
      main.style.height = "540px";
    });
  await expect(iframe).toHaveCSS("height", "540px");
});

for (const [target, repeat] of [
  ["block", 0],
  ["subtree", 200],
] as const) {
  test(`deleting an offscreen HTML ${target} clears its cached height`, async ({ page }) => {
    test.setTimeout(90_000);
    const gate = Promise.withResolvers<void>();
    let holdMeasurement = false;
    await page.route("**/height-widget-gate.js", async (route) => {
      if (holdMeasurement) {
        await gate.promise;
      }
      await route.fulfill({ contentType: "application/javascript", body: "void 0;" });
    });
    await openHeightFixture(page, repeat, '<script src="/height-widget-gate.js"></script>');
    if (target === "subtree") {
      await page.evaluate(() =>
        (window as unknown as DemoWindow).__rivtoDemo.editor.blocks.moveBlock(
          "height-widget",
          "height-parent",
          "inside",
        ),
      );
      await expect(
        page.locator(`[data-block-id="height-parent"] [data-block-id="height-widget"]`),
      ).toBeAttached();
    }
    const widget = page.locator(WIDGET);
    const iframe = widget.locator("iframe");
    const offset = await enableWindowingAtWidget(page);
    await leaveWidgetWindow(page);
    const removedId = target === "subtree" ? "height-parent" : "height-widget";
    await expect(
      page.locator(`[data-journal-document="today"] [data-block-id="${removedId}"]`),
    ).toHaveCount(0);
    const removed = await page.evaluate((id) => {
      const { blocks, history } = (window as unknown as DemoWindow).__rivtoDemo.editor;
      history.clear();
      blocks.removeBlock(id);
      return !blocks.hasBlock(id) && !blocks.hasBlock("height-widget");
    }, removedId);
    expect(removed).toBe(true);
    holdMeasurement = true;
    try {
      await page.evaluate(() =>
        (window as unknown as DemoWindow).__rivtoDemo.editor.history.undo(),
      );
      await page.evaluate((offset) => scrollTo(0, offset), offset);
      await expect(iframe).toHaveCSS("height", "180px");
    } finally {
      gate.resolve();
    }
    await expect(iframe).toHaveCSS("height", "500px");
  });
}

/**
 * Starts windowing with the measured widget still mounted.
 *
 * @param page - Demo with the HTML sizing fixture.
 * @returns Scroll offset from which the widget is in the virtual window.
 */
async function enableWindowingAtWidget(page: Page): Promise<number> {
  await page.locator(WIDGET).evaluate((element) => element.scrollIntoView({ block: "start" }));
  const toggle = page.getByRole("checkbox", { name: "Virtualize page", exact: true });
  await toggle.evaluate((element) => element.focus({ preventScroll: true }));
  await page.keyboard.press("Space");
  await expect(
    page.locator('[data-journal-document="today"] [data-virtualized="true"]').first(),
  ).toBeAttached();
  return page.evaluate(() => scrollY);
}

/**
 * Scrolls the widget out of the virtual window.
 *
 * @param page - Demo with Page windowing enabled.
 * @returns The widget's row and its iframe have both unmounted.
 */
async function leaveWidgetWindow(page: Page): Promise<void> {
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  await expect(page.locator(WIDGET)).toHaveCount(0);
}

/**
 * Mounts a widget whose natural height differs from the unmeasured fallback.
 *
 * Observes inline heights across mounts, including changes before Playwright can poll.
 *
 * @param page - Page that will host the demo.
 * @param repeat - Number of repeated journal sections.
 * @param extraHtml - Optional markup the test adds after the measured content.
 * @returns The iframe has reported 500 px and the observer is recording its subsequent sizes.
 */
async function openHeightFixture(page: Page, repeat: number, extraHtml = ""): Promise<void> {
  await page.goto(`/?test_features=1&repeat=${repeat}`);
  await page.evaluate((extraHtml) => {
    const { blocks } = (window as unknown as DemoWindow).__rivtoDemo.editor;
    const parent = blocks.insertBlock(
      { id: "height-parent", type: "paragraph", content: "Parent" },
      blocks.getInsertionDestinationAfter(blocks.getRootIds()[0]!),
    );
    blocks.insertBlock(
      {
        id: "height-widget",
        type: "html",
        content:
          "<style>main{height:500px}@media(max-width:430px){main{height:620px}}</style><main>Widget</main>" +
          extraHtml,
      },
      blocks.getInsertionDestinationAfter(parent.id),
    );
    blocks.insertBlock(
      { id: "height-next", type: "paragraph", content: "Below the widget" },
      blocks.getInsertionDestinationAfter("height-widget"),
    );
  }, extraHtml);
  await expect(page.locator(`${WIDGET} iframe`)).toHaveCSS("height", "500px");
  await page.evaluate((selector) => {
    const state = window as unknown as DemoWindow;
    state.htmlFrameHeights = [500];
    new MutationObserver(() => {
      const frame = document.querySelector<HTMLIFrameElement>(selector);
      if (frame) {
        const height = parseFloat(frame.style.height);
        if (height !== state.htmlFrameHeights.at(-1)) {
          state.htmlFrameHeights.push(height);
        }
      }
    }).observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["style"],
    });
  }, `${WIDGET} iframe`);
}
