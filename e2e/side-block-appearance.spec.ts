import { expect, test, type Locator, type Page } from "@playwright/test";
import type { ReactEditorApi } from "@chulane/rivto-react";

/** Window handle needed to address the two mounted panel occurrences. */
type AppearanceDemoWindow = {
  readonly __rivtoDemo: { readonly reactEditor: ReactEditorApi };
};

/**
 * Adds identical renderer samples through the main and side panel boundaries.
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
      const editor = (window as unknown as AppearanceDemoWindow).__rivtoDemo.reactEditor;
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
  } as const;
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
 * @returns Resolves after spacing matches Page and the resize grip clears the block handle.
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

  const blockHandle = (await blocks[1]!.locator(".block-handle").boundingBox())!;
  const resizeHandle = (await page
    .getByRole("separator", { name: "Resize left side note" })
    .boundingBox())!;
  expect(blockHandle.x).toBeGreaterThanOrEqual(resizeHandle.x + resizeHandle.width);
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
