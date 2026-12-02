import { expect, test, type Locator, type Page } from "@playwright/test";
import { blockIdSelector } from "./dom-markers";
import { blockDropRegion } from "./drop-regions";

const multiEditor = (page: Page, side: "left" | "right"): Locator =>
  page.locator(`[data-multi-editor="${side}"]`);

/**
 * Reads the serialized document dump of one multi-editor pane.
 *
 * @param editor - Pane whose hidden dump should be parsed.
 * @returns Current block tree for hierarchy assertions.
 */
async function snapshot(editor: Locator) {
  return JSON.parse((await editor.locator("[data-document-state]").textContent()) ?? "");
}

/**
 * Builds a structural multi-selection with Control-click, matching other drag e2e.
 *
 * @param blocks - Blocks that should form one structural selection.
 * @returns Resolves after every block reports structural selection.
 */
async function selectBlocks(blocks: Locator[]): Promise<void> {
  for (const block of blocks) {
    await block
      .locator("[data-block-content]")
      .first()
      .click({ modifiers: ["Control"] });
    await expect(block).toHaveAttribute("data-block-selected", "true");
  }
}

/**
 * Drags a block handle onto another block's declared drop region.
 *
 * @param source - Block whose handle starts the gesture.
 * @param target - Block receiving the drop.
 * @param edge - Declared region; defaults to the explicit child area.
 * @returns Resolves after mouse release.
 * @throws If either bounding box is unavailable.
 */
async function dragOnto(
  source: Locator,
  target: Locator,
  edge: "inside" | "before" | "after" = "inside",
): Promise<void> {
  await source.locator(":scope > .rivto-block-row").hover();
  const handle = await source.locator(".block-handle").first().boundingBox();
  let region;
  const children = target.locator(":scope > .rivto-block-children > [data-block-id]");
  if (edge === "inside" && (await children.count())) {
    region = await (await blockDropRegion(children.last(), "after")).boundingBox();
  } else {
    region = await (await blockDropRegion(target, edge)).boundingBox();
  }
  if (!handle || !region) {
    throw new Error("Expected drag geometry");
  }
  const page = source.page();
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(region.x + region.width / 2, region.y + region.height / 2, { steps: 12 });
  await page.mouse.up();
}

/**
 * Drags a block handle to a viewport point and releases.
 *
 * @param source - Block whose handle starts the gesture.
 * @param point - Release client coordinates in CSS pixels.
 * @returns Resolves after mouse release.
 * @throws If the source handle has no geometry.
 */
async function dragHandleTo(source: Locator, point: { x: number; y: number }): Promise<void> {
  await source.locator(":scope > .rivto-block-row").hover();
  const handle = await source.locator(".block-handle").first().boundingBox();
  if (!handle) {
    throw new Error("Expected drag handle geometry");
  }
  const page = source.page();
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(point.x, point.y, { steps: 12 });
  await page.mouse.up();
}

test.beforeEach(async ({ page }) => {
  await page.goto("/?editors=2");
});

test("drops a multi-selection onto host UI without moving blocks or stealing focus", async ({
  page,
}) => {
  const left = multiEditor(page, "left");
  const parent = left.locator(blockIdSelector("left-parent"));
  const child = left.locator(blockIdSelector("left-child"));
  const stay = left.locator(blockIdSelector("left-stay"));
  const composer = page.locator("[data-demo-external-drop]");

  // Expand the seeded collapsed parent so its child can join the structural selection.
  await parent.locator(".page-collapse-toggle").click();
  await expect(child).toBeVisible();
  const before = await snapshot(left);
  // Parent, its selected child, and a sibling: roots omit the child, selectedIds keep all three.
  await selectBlocks([parent, child, stay]);
  // Expanding the outline can push the host composer below the viewport; Firefox
  // returns null from elementFromPoint outside the layout viewport.
  await composer.scrollIntoViewIfNeeded();
  const box = await composer.boundingBox();
  if (!box) {
    throw new Error("Expected host composer geometry");
  }
  await dragHandleTo(parent, { x: box.x + box.width / 2, y: box.y + box.height / 2 });

  await expect(composer.locator("textarea")).toBeFocused();
  await expect(composer).toHaveAttribute(
    "data-demo-external-drop-ids",
    "left-parent,left-child,left-stay",
  );
  await expect(composer).toHaveAttribute("data-demo-external-drop-roots", "left-parent,left-stay");
  await expect(composer.locator("textarea")).toHaveValue("left-parent,left-child,left-stay");
  expect(await snapshot(left)).toEqual(before);
  await expect(child).toBeVisible();
});

test("keeps cross-document pane drops available beside the host composer", async ({ page }) => {
  const left = multiEditor(page, "left");
  const right = multiEditor(page, "right");
  const source = left.locator(blockIdSelector("left-stay"));
  const target = right.locator(blockIdSelector("right-target"));

  await dragOnto(source, target);

  await expect(left.locator(blockIdSelector("left-stay"))).toHaveCount(0);
  await expect(right.locator(blockIdSelector("left-stay"))).toHaveAttribute(
    "data-block-selected",
    "true",
  );
  await expect(page.locator("[data-demo-external-drop]")).toHaveAttribute(
    "data-demo-external-drop-ids",
    "",
  );
});
