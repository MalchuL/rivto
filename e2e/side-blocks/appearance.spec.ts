/** Renderer parity with Page, note controls, selection and persistent card appearance. */
import { expect, test, type Locator, type Page } from "@playwright/test";
import { addSideBlock } from "../fixtures/side-blocks/gestures";
import type { SideBlockDemoWindow } from "../fixtures/side-blocks/demo-window";

/**
 * Adds identical renderer samples through the main and side panel boundaries.
 *
 * Reads the demo window handle to address the two mounted panel occurrences.
 *
 * @param page - Browser page with both Page occurrences mounted.
 * @returns Resolves after both panels receive the comparison blocks.
 */
async function seedAppearanceSamples(page: Page): Promise<void> {
  for (const [scope, selector] of [
    ["main", '[data-journal-document="today"] .page-surface'],
    ["side", '[data-side-block-placement="left"] .rivto-side-block-content'],
  ] as const) {
    await page.locator(selector).focus();
    await page.evaluate((panelScope) => {
      const editor = (window as SideBlockDemoWindow).__rivtoDemo.reactEditor;
      const panel = editor.panels.getActive();
      if (!panel) {
        throw new Error(`The ${panelScope} panel did not activate`);
      }
      const samples = [
        { type: "paragraph", content: "Appearance sample" },
        { type: "demo.counter", content: "", props: { count: 7 } },
        {
          type: "bento",
          content: "",
          children: [
            {
              type: "paragraph",
              content: "Nested sample",
              pluginData: { bentoWidth: 180 },
            },
          ],
        },
      ];
      for (const [sampleIndex, sample] of samples.entries()) {
        panel.blocks.insertBlock({
          ...sample,
          id: `appearance-${panelScope}-${sampleIndex}`,
        });
      }
    }, scope);
  }
}

/**
 * Reads the computed declarations that define one renderer's ordinary appearance.
 *
 * Geometry that legitimately follows the available width is intentionally excluded.
 *
 * @param locator - Rendered element whose resolved declarations are inspected.
 * @param properties - CSS property names read from the browser's computed style.
 * @returns Resolved property values keyed by the supplied names.
 */
async function computedStyle(
  locator: Locator,
  properties: readonly string[],
): Promise<Record<string, string>> {
  return locator.evaluate((element, names) => {
    const style = getComputedStyle(element);
    return Object.fromEntries(names.map((name) => [name, style.getPropertyValue(name)]));
  }, properties);
}

/**
 * Compares renderer-owned declarations between identical main and side blocks.
 *
 * @param page - Browser page containing the seeded comparison blocks.
 * @returns Resolves after ordinary block, control, and container styles match.
 */
async function expectMatchingRendererStyles(page: Page): Promise<void> {
  const rows = ["main", "side"].map((scope) =>
    page.locator(`[data-block-id="appearance-${scope}-0"] > .rivto-block-row`),
  );
  const controls = ["main", "side"].map((scope) =>
    page.locator(
      `[data-block-id="appearance-${scope}-1"] > .rivto-block-row .custom-counter-block`,
    ),
  );
  const containers = ["main", "side"].map((scope) =>
    page.locator(`[data-block-id="appearance-${scope}-2"] > .rivto-bento-tiles`),
  );
  const properties = {
    block: ["font-family", "font-size", "font-weight", "line-height", "color", "padding", "gap"],
    control: [
      "display",
      "padding",
      "border",
      "border-radius",
      "background-color",
      "color",
      "font-size",
      "font-weight",
      "line-height",
    ],
    container: ["display", "padding", "gap", "min-height", "border-radius", "background-color"],
  };
  await expect(rows[1]!).toBeVisible();
  await expect(controls[1]!).toBeVisible();
  await expect(containers[1]!).toBeVisible();
  expect({
    block: await computedStyle(rows[1]!, properties.block),
    control: await computedStyle(controls[1]!, properties.control),
    container: await computedStyle(containers[1]!, properties.container),
  }).toEqual({
    block: await computedStyle(rows[0]!, properties.block),
    control: await computedStyle(controls[0]!, properties.control),
    container: await computedStyle(containers[0]!, properties.container),
  });
}

/**
 * Checks ordinary root spacing and disjoint left-note pointer targets.
 *
 * @param page - Browser page containing the seeded comparison blocks.
 * @returns Resolves after spacing matches Page and the block handle is present without a resize grip.
 */
async function expectMatchingSpacingAndHitTargets(page: Page): Promise<void> {
  const blocks = ["main-0", "side-0", "main-1", "side-1"].map((id) =>
    page.locator(`[data-block-id="appearance-${id}"]`),
  );
  const bounds = await Promise.all(blocks.map((block) => block.boundingBox()));
  const [mainParagraph, sideParagraph, mainCounter, sideCounter] = bounds.map((box) => box!);
  expect(Math.round(sideCounter.y - sideParagraph.y - sideParagraph.height)).toBe(
    Math.round(mainCounter.y - mainParagraph.y - mainParagraph.height),
  );

  await expect(blocks[1]!.locator(".block-handle")).toBeAttached();
  await expect(page.getByRole("separator", { name: /Resize .* side content/ })).toHaveCount(0);
  await expect(
    page.locator('[data-side-block-placement="left"] .rivto-side-block-content'),
  ).not.toHaveClass(/page-surface/);
}

test("side notes inherit ordinary Page block, control, and container appearance", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  await expect(page.locator('[data-side-block-placement="left"] [data-side-note]')).toBeVisible();
  await seedAppearanceSamples(page);
  await expectMatchingRendererStyles(page);
  await expectMatchingSpacingAndHitTargets(page);
  const sideCounter = page.locator(
    '[data-block-id="appearance-side-1"] > .rivto-block-row .custom-counter-block',
  );
  await sideCounter.click();
  await expect(sideCounter).toHaveText("Count: 8");
});

test("shows side note controls while the pointer or focus is inside", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const note = page.locator(
    '[data-journal-document="today"] [data-side-block-placement="left"] [data-side-note]',
  );
  const controls = note.locator(".demo-side-note-controls");
  const settings = note.getByRole("button", { name: "Side note settings" });
  await page.mouse.move(0, 0);
  await expect(controls).toHaveCSS("opacity", "0");
  await note.locator("[data-side-block-card]").first().hover();
  await expect(controls).toHaveCSS("opacity", "1");
  await page.mouse.move(0, 0);
  await expect(controls).toHaveCSS("opacity", "0");
  await settings.focus();
  await expect(controls).toHaveCSS("opacity", "1");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Side note settings" })).toBeVisible();
});

test("matches Page and side-note selection beneath a host overlay", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const today = page.locator('[data-journal-document="today"]');
  const pageShell = today
    .locator('.page-surface .rivto-block[data-block-type="paragraph"]')
    .first();
  const sideShell = today
    .locator('[data-side-block-placement="left"] .rivto-block[data-block-type="paragraph"]')
    .first();
  const pageInput = pageShell.getByRole("textbox", { name: "Markdown block content" });
  const sideInput = sideShell.getByRole("textbox", { name: "Markdown block content" });
  const controls = today.locator(".demo-side-note-controls").first();
  const settings = controls.getByRole("button", { name: "Side note settings" });
  await pageInput.click({ modifiers: ["Control"] });
  await expect(pageShell).toHaveAttribute("data-block-selected", "true");
  const pageOutline = await pageShell.evaluate((element) => getComputedStyle(element).outline);
  await sideInput.click({ modifiers: ["Control"] });
  await expect(sideShell).toHaveAttribute("data-block-selected", "true");
  expect(await sideShell.evaluate((element) => getComputedStyle(element).outline)).toBe(
    pageOutline,
  );
  await expect(controls).toHaveCSS("opacity", "1");
  await page.evaluate(() => {
    const overlay = document.createElement("div");
    overlay.dataset.testHostOverlay = "true";
    Object.assign(overlay.style, {
      position: "fixed",
      inset: "0",
      zIndex: "1",
    });
    document.body.append(overlay);
  });
  for (const target of [pageShell, sideShell, settings]) {
    expect(
      await target.evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        return document
          .elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
          ?.getAttribute("data-test-host-overlay");
      }),
    ).toBe("true");
  }
  await page.locator("[data-test-host-overlay]").evaluate((overlay) => overlay.remove());
  await sideInput.click();
  await expect(sideShell).not.toHaveAttribute("data-block-selected", "true");
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("!");
  await expect(sideInput).toHaveText("A note on the left.!");
});

/**
 * Compares inherited note fill with an explicit nested block background.
 *
 * @param side - Left note containing the first writing block.
 * @returns Resolves after checking computed colors and removing both temporary children in one history batch.
 * @throws If insertion, style checks or child removal fails.
 */
async function expectNestedBackgrounds(side: Locator): Promise<void> {
  const page = side.page();
  const styledBlocks = await page.evaluate(() => {
    const side = document.querySelector<HTMLElement>(
      '[data-journal-document="today"] [data-side-block-placement="left"]',
    )!;
    const editor = window.__rivtoDemo.editor;
    const note = editor
      .getDocument()
      .pluginData.getField<{ data: { rootBlockId: string } }>("editor_sides", [
        "nodes",
        side.dataset.sideBlockId!,
      ])!;
    const parentId = editor.blocks.getChildIds(note.data.rootBlockId)[0]!;
    const nested = editor.blocks.insertBlock(
      { type: "paragraph", content: "Nested inherited background" },
      { parentId },
    );
    const explicit = editor.blocks.insertBlock(
      {
        type: "paragraph",
        content: "Explicit block background",
        listProps: { style: { background: { color: "#d3f9d8" } } },
      },
      { parentId },
    );
    return { parentId, nestedId: nested.id, explicitId: explicit.id };
  });
  for (const id of [styledBlocks.parentId, styledBlocks.nestedId]) {
    await expect(side.locator(`[data-block-id="${id}"]`)).toHaveCSS(
      "background-color",
      "rgba(0, 0, 0, 0)",
    );
  }
  await expect(side.locator(`[data-block-id="${styledBlocks.explicitId}"]`)).toHaveCSS(
    "background-color",
    "rgb(211, 249, 216)",
  );
  await page.evaluate(({ nestedId, explicitId }) => {
    const editor = window.__rivtoDemo.editor;
    editor.history.batchUpdates(() => {
      editor.blocks.removeBlock(nestedId);
      editor.blocks.removeBlock(explicitId);
    });
  }, styledBlocks);
}

/**
 * Checks fill history, animated borders, reduced motion and switching appearance modes.
 *
 * @param side - Left side item with the settings dialog open.
 * @param note - Note frame whose computed background and border are checked.
 * @returns Resolves after restoring card mode and closing the settings dialog.
 * @throws If controls or rendered styles diverge from the selected settings.
 */
async function configureCardAppearance(side: Locator, note: Locator): Promise<void> {
  const page = side.page();
  const settings = page.getByRole("dialog", { name: "Side note settings" });
  const fill = settings.getByRole("group", { name: "Fill color" });
  const border = settings.getByRole("group", { name: "Border color" });
  await page.evaluate(() => window.__rivtoDemo.editor.history.clear());
  await fill.getByRole("button", { name: "red", exact: true }).click();
  await page.evaluate(() => window.__rivtoDemo.editor.history.undo());
  await expect(fill.getByRole("button", { name: "Default", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.evaluate(() => window.__rivtoDemo.editor.history.redo());
  await expect(fill.getByRole("button", { name: "red", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expectNestedBackgrounds(side);
  await fill.getByRole("button", { name: "transparent", exact: true }).click();
  await expect(note).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await fill.getByRole("button", { name: "red", exact: true }).click();
  await border.getByRole("button", { name: "transparent", exact: true }).click();
  await expect(note).toHaveCSS("border-top-color", "rgba(0, 0, 0, 0)");
  await border.getByRole("button", { name: "blue", exact: true }).click();
  await settings.getByLabel("Border style").selectOption("dashed");
  await settings.getByLabel("Animate dashes").check();
  await expect(note).toHaveAttribute("data-border-style", "dashed");
  await expect(note.locator(".demo-side-note-border rect")).toHaveCSS(
    "animation-name",
    "demo-side-note-dashes",
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(note.locator(".demo-side-note-border rect")).toHaveCSS("animation-name", "none");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await settings.getByLabel("Appearance").selectOption("editor");
  await expect(note).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(note.locator(".demo-side-note-border")).toHaveCount(0);
  await settings.getByLabel("Appearance").selectOption("card");
  await expect(fill.getByRole("button", { name: "red", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.keyboard.press("Escape");
}

/**
 * Checks the stored container appearance and reloads the document from its dump.
 *
 * @param note - Live frame locator for the styled left note.
 * @returns Resolves once the restored frame shows animated borders.
 * @throws If the container is missing, reloading fails or appearance differs.
 */
async function expectAppearanceAfterReload(note: Locator): Promise<void> {
  const page = note.page();
  const saved = await page.evaluate(() => {
    const editor = window.__rivtoDemo.editor;
    const noteId = document.querySelector<HTMLElement>(
      '[data-journal-document="today"] [data-side-block-placement="left"]',
    )!.dataset.sideBlockId;
    const doc = editor.getDocument();
    const record = doc.pluginData.getField<{ data: { rootBlockId: string } }>("editor_sides", [
      "nodes",
      noteId!,
    ])!;
    const props = doc.blocks.getBlockNode(record.data.rootBlockId)!.props;
    editor.load(editor.dump());
    return props;
  });
  expect(saved).toMatchObject({
    fill: "red",
    borderColor: "blue",
    borderStyle: "dashed",
    animated: true,
    appearance: "card",
  });
  await expect(note).toHaveAttribute("data-border-animated", "true");
}

test("styles a side note and restores its empty state and deleted container", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  const note = side.locator("[data-side-note]");
  await expect(side.getByRole("button", { name: /Press to add a block/ })).toHaveCount(0);
  await expect(side.getByRole("button", { name: "Delete block" })).toHaveCount(0);
  await note.hover();
  await side.getByRole("button", { name: "Side note settings" }).click();
  await configureCardAppearance(side, note);
  await expectAppearanceAfterReload(note);
  await side
    .getByRole("textbox", { name: "Markdown block content" })
    .click({ modifiers: ["Control"] });
  await page.keyboard.press("Delete");
  await expect(side.locator("[data-side-block-card]")).toHaveCount(0);
  await addSideBlock(page, side);
  await expect(side.getByRole("textbox", { name: "Markdown block content" })).toHaveCount(1);
  await expect(side.getByRole("button", { name: /Press to add a block/ })).toHaveCount(0);
  await note.hover();
  await side.getByRole("button", { name: "Delete note" }).click();
  await expect(side).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(side).toHaveCount(1);
  await expect(note).toHaveAttribute("data-border-animated", "true");
});
