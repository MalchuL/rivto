/** Pointer moves for open space, sibling order and nesting inside side notes. */
import { expect, test, type Page, type Locator } from "@playwright/test";
import { addSideBlock, deleteSideCard } from "../../fixtures/side-blocks/gestures";
import { waitTwoFrames } from "../../fixtures/side-blocks/layout";

/**
 * Drags a card into the note's free space and checks its receiving feedback before release.
 *
 * @param page - Browser receiving the pointer gesture.
 * @param handle - Source card's drag handle.
 * @param note - Receiving note, including its frame and empty-state control.
 * @param placement - Free space above or below the cards, or the empty Add block control.
 * @returns Resolves after releasing the drag over the verified destination.
 */
async function dropInSideNoteSpace(
  page: Page,
  handle: Locator,
  note: Locator,
  placement: "first" | "last" | "empty",
): Promise<void> {
  await handle.hover();
  const from = (await handle.boundingBox())!;
  const zone =
    placement === "empty" ? note.getByRole("button", { name: /Press to add a block/ }) : note;
  const box = (await zone.boundingBox())!;
  let y = box.y + box.height / 2;
  if (placement === "first") {
    y = box.y + 3;
  } else if (placement === "last") {
    y = box.y + box.height - 3;
  }
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, y, { steps: 12 });
  if (placement === "empty") {
    await expect(
      note.locator('[data-rivto-block-editor][data-block-drop-active="true"]'),
    ).toBeVisible();
  } else {
    const line = note.locator(".rivto-block-drop-line:visible");
    await expect(line).toHaveCount(1);
    const cards = note.locator("[data-side-block-card] > [data-block-id]");
    const bounds = (await (placement === "first" ? cards.first() : cards.last()).boundingBox())!;
    const edge = placement === "first" ? bounds.y : bounds.y + bounds.height;
    const indicator = (await line.boundingBox())!;
    expect(Math.abs(indicator.y + indicator.height / 2 - edge)).toBeLessThan(2);
  }
  await page.mouse.up();
}

/**
 * Prepares open space before, after or in place of the left note’s cards.
 *
 * @param note - Note frame initially containing one card.
 * @param placement - Intended destination for the dragged card.
 * @returns Resolves to the container ID and the child order immediately before the drag.
 * @throws If the fixture fails to reach the required card count.
 */
async function prepareDropSpace(note: Locator, placement: "first" | "last" | "empty") {
  const page = note.page();
  const cards = note.locator("[data-side-block-card] > [data-block-id]");
  await expect(cards).toHaveCount(1);
  const parentId = await cards
    .first()
    .evaluate((el) =>
      window.__rivtoDemo.editor.blocks.getParentId(el.getAttribute("data-block-id")!)!,
    );
  if (placement === "empty") {
    await deleteSideCard(page, note.locator("[data-side-block-card]").first());
  } else {
    await addSideBlock(page, note);
  }
  await expect(cards).toHaveCount(placement === "empty" ? 0 : 2);
  if (placement === "last") {
    // The note can have more available space than its usual padding.
    await note.evaluate((element) => {
      element.style.minHeight = `${element.getBoundingClientRect().height + 60}px`;
    });
    await waitTwoFrames(page);
  }
  const original = await cards.evaluateAll((els) =>
    els.map((el) => el.getAttribute("data-block-id")!),
  );
  return { parentId, original };
}

for (const placement of ["first", "last", "empty"] as const) {
  test(`drops into the ${placement} position of a side note from its open space`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto("/");
    const today = page.locator('[data-journal-document="today"]');
    const source = today
      .locator('[data-side-block-placement="right"] [data-side-block-card]')
      .first();
    const note = today.locator('[data-side-block-placement="left"] [data-side-note]').first();
    const { parentId, original } = await prepareDropSpace(note, placement);
    const sourceId = (await source
      .locator(":scope > [data-block-id]")
      .getAttribute("data-block-id"))!;
    const handle = source.locator(".block-handle").first();
    await dropInSideNoteSpace(page, handle, note, placement);
    /**
     * Reads the destination order after the drop and again after undo.
     *
     * @returns Resolves to the current direct child IDs of the receiving side container.
     */
    const readChildIds = () =>
      page.evaluate((id) => window.__rivtoDemo.editor.blocks.getChildIds(id), parentId);
    await expect
      .poll(readChildIds)
      .toEqual(placement === "first" ? [sourceId, ...original] : [...original, sourceId]);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(readChildIds).toEqual(original);
    await expect(source.locator(":scope > [data-block-id]")).toHaveAttribute(
      "data-block-id",
      sourceId,
    );
  });
}

test("drags side cards into a different order and undoes the move", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  await addSideBlock(page, side);
  const cards = side.locator("[data-side-block-card]");
  await cards.nth(1).getByRole("textbox", { name: "Markdown block content" }).fill("Second");
  const source = cards.nth(1).locator(".rivto-block-row").first();
  await source.hover();
  const handle = source.locator(".block-handle").first();
  await expect(handle).toHaveAttribute("data-draggable", "true");
  const from = (await handle.boundingBox())!;
  const target = (await cards.first().locator(".rivto-block-row").first().boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x + target.width / 2, target.y + 2, { steps: 15 });
  await expect(page.locator(".rivto-block-drop-line:visible")).toHaveCount(1);
  await page.mouse.up();
  await expect(cards.first()).toContainText("Second");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(cards.nth(1)).toContainText("Second");
});

/**
 * Checks the note-local hierarchy before or after one ordinary nesting move.
 *
 * @param page - Browser page owning the side note editor.
 * @param rootId - Side-note container whose direct order is inspected, as returned by the parent lookup.
 * @param parentId - Ordinary receiving block.
 * @param childId - Moved ordinary block.
 * @param nested - Whether the child is expected inside the receiver.
 * @returns Resolves when canonical parentage and both child lists match.
 */
async function expectSideNestingState(
  page: Page,
  rootId: string | null | undefined,
  parentId: string,
  childId: string,
  nested: boolean,
): Promise<void> {
  const expected = nested
    ? { childParent: parentId, children: [childId], order: [parentId] }
    : { childParent: rootId, children: [], order: [parentId, childId] };
  await expect
    .poll(() =>
      page.evaluate(
        ({ rootId, parentId, childId }) => ({
          childParent: window.__rivtoDemo.editor.blocks.getParentId(childId),
          children: window.__rivtoDemo.editor.blocks.getChildIds(parentId),
          order: window.__rivtoDemo.editor.blocks.getChildIds(rootId!),
        }),
        { rootId, parentId, childId },
      ),
    )
    .toEqual(expected);
}

test("drops a side card inside another block and undoes the nesting", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  await addSideBlock(page, side);
  const cards = side.locator("[data-side-block-card]");
  const parentId = (await cards
    .first()
    .locator(".rivto-block")
    .first()
    .getAttribute("data-block-id"))!;
  const childId = (await cards
    .nth(1)
    .locator(".rivto-block")
    .first()
    .getAttribute("data-block-id"))!;
  const rootId = await page.evaluate(
    (id) => window.__rivtoDemo.editor.blocks.getParentId(id),
    parentId,
  );
  const handle = cards.nth(1).locator(".block-handle").first();
  await handle.hover();
  const from = (await handle.boundingBox())!;
  const content = (await cards
    .first()
    .locator(":scope > .rivto-block > .rivto-block-row .rivto-block-content")
    .boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(content.x + content.width / 2, content.y + content.height / 2, {
    steps: 15,
  });
  await expect(
    side.locator(`[data-block-id="${parentId}"][data-block-drop-active="true"]`),
  ).toBeVisible();
  await expect(page.locator(".rivto-block-drop-line:visible")).toHaveCount(0);
  await page.mouse.up();
  await expectSideNestingState(page, rootId, parentId, childId, true);
  await page.keyboard.press("ControlOrMeta+z");
  await expectSideNestingState(page, rootId, parentId, childId, false);
});
