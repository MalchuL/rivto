import { expect, test, type Locator } from "@playwright/test";
import { blockIdSelector } from "./dom-markers";
import { blockDropRegion } from "./drop-regions";

/** One rendered block with its actual parent, read from the page surface DOM. */
interface OutlineEntry {
  readonly id: string;
  readonly parentId: string | null;
  readonly text: string;
}

/**
 * Reads the rendered page hierarchy of one synchronized pane.
 *
 * @param pane - `?sync=1` pane whose page surface is read.
 * @returns Blocks in document order with their nearest rendered parent block.
 */
async function outline(pane: Locator): Promise<OutlineEntry[]> {
  return pane
    .locator(".page-surface")
    .first()
    .evaluate((surface) =>
      [...surface.querySelectorAll<HTMLElement>("[data-block-id]")].map((block) => ({
        id: block.dataset.blockId!,
        parentId:
          block.parentElement?.closest<HTMLElement>("[data-block-id]")?.dataset.blockId ?? null,
        text:
          block.querySelector(":scope > .rivto-block-row [data-block-content]")?.textContent ?? "",
      })),
    );
}

/**
 * Drags a block's universal handle into the explicit child area of another block.
 *
 * @param source - Block whose handle starts the gesture.
 * @param target - Block receiving the dragged roots as children.
 * @returns Resolves after mouse release; callers assert the resulting hierarchy.
 * @throws If the source handle has no geometry or browser input fails.
 */
async function dragInside(source: Locator, target: Locator): Promise<void> {
  await source.locator(":scope > .rivto-block-row").hover();
  const handle = await source.locator(".block-handle").first().boundingBox();
  if (!handle) {
    throw new Error("Expected drag handle geometry");
  }
  const region = await (await blockDropRegion(target, "inside")).boundingBox();
  const page = source.page();
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(region.x + region.width / 2, region.y + region.height / 2, { steps: 12 });
  await page.mouse.up();
}

/**
 * Types a parent with one nested child after the seeded paragraphs of the left view.
 *
 * @param left - Source pane receiving keyboard input.
 * @param right - Replicated pane that must show the same hierarchy.
 * @returns Synchronized outline of both views after the branch was created.
 * @throws If the replicated view does not converge on the left hierarchy.
 */
async function createNestedBranch(left: Locator, right: Locator): Promise<OutlineEntry[]> {
  const page = left.page();
  const content = '[data-block-type="paragraph"] [data-block-content]';
  await expect(right.locator(content)).toHaveCount(2);
  await left.locator(content).last().click();
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Parent");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Child");
  await page.keyboard.press("Tab");
  await expect.poll(async () => (await outline(right)).length).toBe(4);
  const created = await outline(left);
  await expect.poll(() => outline(right)).toEqual(created);
  return created;
}

test("moves a nested block in place between two replicated views of one page", async ({ page }) => {
  await page.goto(`/?sync=1&room=replica-drag-${Date.now()}-${Math.random()}`);
  const left = page.locator('[data-editor-sync="left"]');
  const right = page.locator('[data-editor-sync="right"]');
  const before = await createNestedBranch(left, right);
  const [target, , parent, child] = before;
  expect(child!.parentId).toBe(parent!.id);

  await dragInside(
    left.locator(blockIdSelector(parent!.id)),
    right.locator(blockIdSelector(target!.id)),
  );

  const moved = [target!, { ...parent!, parentId: target!.id }, child!, before[1]!];
  await expect.poll(() => outline(right)).toEqual(moved);
  await expect.poll(() => outline(left)).toEqual(moved);
  await expect(right.locator(blockIdSelector(parent!.id))).toHaveAttribute(
    "data-block-selected",
    "true",
  );

  // The receiving view rejects a drop of the dragged subtree into its own descendant.
  await dragInside(
    left.locator(blockIdSelector(parent!.id)),
    right.locator(blockIdSelector(child!.id)),
  );
  await expect.poll(() => outline(right)).toEqual(moved);
  await expect.poll(() => outline(left)).toEqual(moved);

  await right.locator('[data-editor-action="undo"]').click();
  await expect.poll(() => outline(right)).toEqual(before);
  await expect.poll(() => outline(left)).toEqual(before);
});
