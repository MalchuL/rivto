/** Default Page placement, narrow viewports and physical sides in RTL. */
import { expect, test, type Locator } from "@playwright/test";
import { expectAligned } from "../../fixtures/side-blocks/layout";

/**
 * Measures the authored section after it enters the browser's rendering range.
 *
 * @param contents - Authored section in document order, excluding side notes.
 * @returns Block rectangles in document coordinates, independent of scrolling to the notes.
 */
async function readPageLayout(contents: Locator) {
  await contents.nth(3).scrollIntoViewIfNeeded();
  await expect.poll(async () => (await contents.first().boundingBox())?.height).toBeGreaterThan(30);
  await expect.poll(async () => (await contents.nth(3).boundingBox())?.height).toBeGreaterThan(30);
  return contents.evaluateAll((elements) =>
    elements.map((element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return { x: x + window.scrollX, y: y + window.scrollY, width, height };
    }),
  );
}

/**
 * Checks the default side note bounds and alignment before editing either note.
 *
 * @param today - Journal containing the authored Page and both notes.
 * @returns Resolves to the left and right locators used for editing and deletion.
 * @throws If either side is hidden, overlaps the paper or misses its anchor.
 */
async function expectDefaultPlacement(today: Locator) {
  const surface = today.locator(".page-surface").first();
  await expect(surface).toHaveCSS("min-height", "160px");
  const left = today.locator('[data-side-block-placement="left"]');
  const right = today.locator('[data-side-block-placement="right"]');
  await expect(left).toBeVisible();
  await expect(right).toBeVisible();
  await expect(left.getByRole("textbox", { name: "Markdown block content" })).toHaveText(
    "A note on the left.",
  );
  await expect(right.getByRole("textbox", { name: "Markdown block content" })).toHaveText(
    "A note on the right.",
  );
  const paper = (await surface.boundingBox())!;
  const leftBox = (await left.boundingBox())!;
  const rightBox = (await right.boundingBox())!;
  expect(leftBox.x + leftBox.width).toBeLessThanOrEqual(paper.x);
  expect(rightBox.x).toBeGreaterThanOrEqual(paper.x + paper.width);
  const anchor = today.locator(".page-surface [data-block-id]").first();
  await expectAligned(anchor, left);
  await expectAligned(anchor, right, "top");
  return { left, right };
}

test("the default demo aligns both notes and releases the right reservation on deletion", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const today = page.locator('[data-journal-document="today"]');
  const { left, right } = await expectDefaultPlacement(today);
  const contents = today.locator(".page-surface [data-block-content]").filter({
    hasText:
      /A weekend outdoors|A few plans for slowing down|A morning with the birds|Take the long path by the water|The lake is usually quiet/,
  });
  await expect(contents).toHaveCount(5);
  await expect(contents.first()).toContainText("A weekend outdoors");
  await expect(contents.nth(4)).toContainText("The lake is usually quiet");
  const before = await readPageLayout(contents);
  await left.getByRole("textbox", { name: "Markdown block content" }).fill("Updated left note");
  await right.getByRole("textbox", { name: "Markdown block content" }).fill("Updated right note");
  await expect(left.getByRole("textbox", { name: "Markdown block content" })).toHaveText(
    "Updated left note",
  );
  await expect(right.getByRole("textbox", { name: "Markdown block content" })).toHaveText(
    "Updated right note",
  );
  await left.locator("[data-side-note]").hover();
  await left.getByRole("button", { name: "Delete note" }).click();
  await right.locator("[data-side-note]").hover();
  await right.getByRole("button", { name: "Delete note" }).click();
  await expect(today.locator("[data-side-block-id]")).toHaveCount(0);
  const after = await readPageLayout(contents);
  const released = before[0]!.y - after[0]!.y;
  expect(released).toBeGreaterThan(0);
  for (const [index, box] of after.entries()) {
    const original = before[index]!;
    expect(box).toEqual({ ...original, y: original.y - released });
  }
});

test("the demo stacks side notes after the page on a narrow viewport", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 900 });
  await page.goto("/");
  const today = page.locator('[data-journal-document="today"]');
  const surface = today.locator(".page-surface").first();
  await expect(surface).toBeVisible();
  const surfaceBounds = (await surface.boundingBox())!;
  const boxes = [];
  for (const placement of ["left", "right"]) {
    const side = today.locator(`[data-side-block-placement="${placement}"]`);
    await expect(side).toBeVisible();
    const bounds = (await side.boundingBox())!;
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(375);
    await expect(side.getByRole("textbox", { name: "Markdown block content" })).toBeVisible();
    expect(bounds.y).toBeGreaterThanOrEqual(surfaceBounds.y + surfaceBounds.height);
    boxes.push(bounds);
  }
  const anchor = today.locator(".page-surface [data-block-id]").first();
  await expect.poll(() => anchor.evaluate((el: HTMLElement) => el.style.marginBottom)).toBe("");
  boxes.sort((first, second) => first.y - second.y);
  expect(boxes[1]!.y).toBeGreaterThanOrEqual(boxes[0]!.y + boxes[0]!.height);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("left and right remain on their physical sides in RTL", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  await page.evaluate(() => {
    document.documentElement.dir = "rtl";
  });
  const today = page.locator('[data-journal-document="today"]');
  const paper = today.locator(".page-surface").first();
  const left = today.locator('[data-side-block-placement="left"]');
  const right = today.locator('[data-side-block-placement="right"]');
  await expect(left).toBeVisible();
  await expect(right).toBeVisible();
  await expect
    .poll(async () => {
      const surfaceBox = await paper.boundingBox();
      const leftBox = await left.boundingBox();
      const rightBox = await right.boundingBox();
      return (
        !!surfaceBox &&
        !!leftBox &&
        !!rightBox &&
        leftBox.x + leftBox.width <= surfaceBox.x &&
        rightBox.x >= surfaceBox.x + surfaceBox.width
      );
    })
    .toBe(true);
});
