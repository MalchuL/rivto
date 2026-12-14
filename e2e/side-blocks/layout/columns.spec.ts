/** Arbitrary components share real Page gaps across independent columns. */
import { expect, test, type Locator, type Page } from "@playwright/test";
import type { SideBlockDemoWindow } from "../../fixtures/side-blocks/types";

/**
 * Creates adjacent roots with a two-level outline ending at the first root's edge.
 *
 * @param page - Browser page with the side-layout demo enabled.
 * @returns Addressed shells and the scoped Page for measurements and insertion.
 */
async function createOutline(page: Page) {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/?sideBlocks=1");
  const today = page.locator('[data-journal-document="today"]');
  await expect(today.locator(".page-surface [data-block-content]").first()).toBeVisible();
  const ids = await page.evaluate(() => {
    const { editor, getSideBlockPage } = (window as SideBlockDemoWindow).__rivtoDemo;
    const { pageRootId } = getSideBlockPage(editor.getDocument())!;
    const parent = editor.blocks.insertBlock(
      { type: "paragraph", content: "First root" },
      { parentId: pageRootId },
    ).id;
    const child = editor.blocks.insertBlock(
      { type: "paragraph", content: "Child" },
      { parentId: parent },
    ).id;
    const leaf = editor.blocks.insertBlock(
      { type: "paragraph", content: "Leaf" },
      { parentId: child },
    ).id;
    const following = editor.blocks.insertBlock(
      { type: "paragraph", content: "Second root" },
      { parentId: pageRootId },
    ).id;
    return { parent, leaf, following, pageRootId };
  });
  const first = today.locator(`[data-block-id="${ids.parent}"]`).first();
  const second = today.locator(`[data-block-id="${ids.following}"]`).first();
  await expect(second).toBeVisible();
  const base = 4;
  await expect.poll(() => gap(first, second)).toBeCloseTo(base, 0);
  return { today, first, second, ids, base };
}

/**
 * Measures the physical gap left between two matching DOM boxes.
 *
 * @param first - Earlier block shell or component.
 * @param second - Following block shell or component.
 * @returns Vertical separation in CSS pixels, negative for overlaps.
 */
async function gap(first: Locator, second: Locator) {
  const a = (await first.boundingBox())!;
  const b = (await second.boundingBox())!;
  return b.y - a.y - a.height;
}

test("shares one 108px reservation across adjacent subtrees and splits it on insertion", async ({
  page,
}) => {
  const { today, first, second, ids, base } = await createOutline(page);
  const fixture = await page.evaluateHandle(({ parent, following }) => {
    const { sideLayout } = (window as SideBlockDemoWindow).__rivtoDemo;
    const left = sideLayout.addColumn({ position: "left", alignment: "after" });
    const right = sideLayout.addColumn({ position: "right", alignment: "before" });
    const flow = sideLayout.addColumn({ position: "right", alignment: "before", spacing: "flow" });
    left.append(parent, "Left bottom");
    left.prepend(parent, "Left top");
    right.append(following, "Right before");
    flow.append(following, "Floating");
    return { left, right, flow, sideLayout };
  }, ids);
  const items = today.locator("[data-side-layout-item-id]");
  await expect(items).toHaveCount(4);
  await expect(items.locator("[data-side-block-resize]")).toHaveCount(0);
  await items.evaluateAll((elements) => {
    elements.forEach((element, index) => {
      element.style.height = `${[50, 50, 80, 300][index]}px`;
    });
  });
  await expect.poll(() => gap(first, second)).toBeCloseTo(base + 108, 0);
  await expect
    .poll(() => gap(first, today.getByText("Left top", { exact: true })))
    .toBeCloseTo(0, 0);
  await expect
    .poll(() => gap(today.getByText("Right before", { exact: true }), second))
    .toBeCloseTo(0, 0);
  const id = await page.evaluate(({ pageRootId, following }) => {
    const { editor } = (window as SideBlockDemoWindow).__rivtoDemo;
    return editor.blocks.insertBlock(
      { type: "paragraph", content: "Inserted root" },
      { parentId: pageRootId, beforeId: following },
    ).id;
  }, ids);
  const middle = today.locator(`[data-block-id="${id}"]`).first();
  await expect.poll(() => gap(first, middle)).toBeCloseTo(base + 108, 0);
  await expect.poll(() => gap(middle, second)).toBeCloseTo(base + 80, 0);
  await fixture.evaluate(({ left, right, flow, sideLayout }) => {
    left.clear();
    sideLayout.removeColumn(right);
    sideLayout.removeColumn(flow);
  });
  await expect(items).toHaveCount(0);
  await expect.poll(() => gap(first, middle)).toBeCloseTo(base, 0);
  await expect.poll(() => gap(middle, second)).toBeCloseTo(base, 0);
});

test("stacks a final nested child before its parent at one centered subtree edge", async ({
  page,
}) => {
  const { today, first, second, ids, base } = await createOutline(page);
  await page.evaluate(({ parent, leaf }) => {
    const { sideLayout } = (window as SideBlockDemoWindow).__rivtoDemo;
    const center = sideLayout.addColumn({
      position: "center",
      alignment: "after",
      width: "50%",
      offset: -24,
    });
    center.append(parent, "After parent");
    center.append(leaf, "After leaf");
  }, ids);
  const boundary = today.locator("[data-side-layout]").first();
  const parentItem = today.getByText("After parent", { exact: true });
  const childItem = today.getByText("After leaf", { exact: true });
  await expect(childItem).toBeVisible();
  await expect.poll(() => gap(first, childItem)).toBeCloseTo(0, 0);
  await expect.poll(() => gap(childItem, parentItem)).toBeCloseTo(8, 0);
  await expect.poll(() => gap(parentItem, second)).toBeCloseTo(base, 0);
  const bounds = (await boundary.boundingBox())!;
  const child = (await childItem.boundingBox())!;
  expect(child.width).toBeCloseTo(bounds.width / 2, 0);
  expect(child.x).toBeCloseTo(bounds.x + bounds.width / 4 - 24, 0);
  const row = first.locator(":scope > .rivto-block-row");
  await row.evaluate((element) => {
    element.scrollIntoView({ block: "center", behavior: "instant" });
  });
  await expect(row).toBeInViewport({ ratio: 1 });
  await row.locator("[data-collapse-toggle]").click();
  await expect(childItem).toBeHidden();
  await expect.poll(() => gap(first, parentItem)).toBeCloseTo(0, 0);
  await expect.poll(() => gap(parentItem, second)).toBeCloseTo(base, 0);
});

test("uses a plain item's full width above 960px and clips only to the actual viewport", async ({
  page,
}) => {
  await page.setViewportSize({ width: 3200, height: 1000 });
  await page.goto("/?sideBlocks=1");
  const today = page.locator('[data-journal-document="today"]');
  await expect(today.locator(".page-surface [data-block-content]").first()).toBeVisible();
  await page.evaluate(() => {
    const { editor, getSideBlockPage, sideLayout } = (window as SideBlockDemoWindow).__rivtoDemo;
    const { pageRootId } = getSideBlockPage(editor.getDocument())!;
    const column = sideLayout.addColumn({ position: "right", width: 1030, spacing: "flow" });
    column.append(editor.blocks.getChildIds(pageRootId)[0]!, "Plain wide content");
  });
  const item = today.getByText("Plain wide content", { exact: true });
  await expect(item).toBeVisible();
  await expect.poll(async () => (await item.boundingBox())?.width).toBeCloseTo(1030, 0);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect
    .poll(async () => {
      const bounds = (await item.boundingBox())!;
      return bounds.x + bounds.width;
    })
    .toBeCloseTo(1440, 0);
  await page.setViewportSize({ width: 3200, height: 1000 });
  await expect.poll(async () => (await item.boundingBox())?.width).toBeCloseTo(1030, 0);
});

/**
 * Installs one persistent and one temporary item at a visible root in a named column.
 *
 * @param page - Demo whose document adapter stores column widths in undo history.
 * @returns Both frames and a reader for the shared preference independent of CSS.
 */
async function createResizableColumn(page: Page) {
  await page.setViewportSize({ width: 1920, height: 1000 });
  await page.goto("/?sideBlocks=1");
  const today = page.locator('[data-journal-document="today"]');
  await expect(today.locator(".page-surface [data-block-content]").first()).toBeVisible();
  const id = await page.evaluate(() => {
    const { editor, getSideBlockPage, sideLayout } = (window as SideBlockDemoWindow).__rivtoDemo;
    const { pageRootId } = getSideBlockPage(editor.getDocument())!;
    const anchor = editor.blocks.getChildIds(pageRootId)[0]!;
    const column = sideLayout.addColumn({
      id: "shared-width",
      position: "right",
      resize: "column",
      width: 220,
    });
    column.register({ type: "label", render: () => "Stored label" });
    const nodeId = column.append(anchor, { type: "label", data: {} });
    column.append(anchor, "Temporary label");
    return nodeId;
  });
  const items = today.locator('[data-side-column-id="shared-width"]');
  await expect(items).toHaveText(["Stored label", "Temporary label"]);
  const savedWidth = () =>
    page.evaluate(
      () =>
        (window as SideBlockDemoWindow).__rivtoDemo.sideNodeStore.getColumn("shared-width").width,
    );
  const widths = () =>
    items.evaluateAll((frames) => frames.map((frame) => frame.getBoundingClientRect().width));
  return { id, items, savedWidth, widths };
}

test("previews the whole column and restores its saved width after undo, redo and remount", async ({
  page,
}) => {
  const { id, items, savedWidth, widths } = await createResizableColumn(page);
  await expect.poll(widths).toEqual([220, 220]);
  const handle = items.first().getByRole("separator", { name: "Resize right side content" });
  await handle.scrollIntoViewIfNeeded();
  await handle.hover();
  const bounds = (await handle.boundingBox())!;
  await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width / 2 + 40, bounds.y + bounds.height / 2);
  await expect.poll(widths).toEqual([260, 260]);
  expect(await savedWidth()).toBeUndefined();
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect.poll(widths).toEqual([220, 220]);
  expect(await savedWidth()).toBeUndefined();
  await handle.press("ArrowRight");
  await expect.poll(widths).toEqual([230, 230]);
  expect(await savedWidth()).toBe(230);
  await page.evaluate(() => (window as SideBlockDemoWindow).__rivtoDemo.editor.history.undo());
  await expect.poll(widths).toEqual([220, 220]);
  expect(await savedWidth()).toBeUndefined();
  await page.evaluate(() => (window as SideBlockDemoWindow).__rivtoDemo.editor.history.redo());
  await expect.poll(widths).toEqual([230, 230]);
  await page.evaluate(() => {
    const { sideLayout } = (window as SideBlockDemoWindow).__rivtoDemo;
    sideLayout.removeColumn(sideLayout.getColumn("shared-width")!);
    sideLayout.addColumn({ id: "shared-width", position: "right", width: 310, resize: "column" });
  });
  await expect(items).toHaveCount(0);
  await page.evaluate(() => {
    const { sideLayout } = (window as SideBlockDemoWindow).__rivtoDemo;
    sideLayout
      .getColumn("shared-width")!
      .register({ type: "label", render: () => "Restored label" });
  });
  await expect(items).toHaveText(["Restored label"]);
  await expect(items).toHaveAttribute("data-side-block-id", id);
  await expect.poll(widths).toEqual([230]);
});
