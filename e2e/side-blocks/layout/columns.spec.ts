/** Arbitrary components share real Page gaps across independent columns. */
import { expect, test, type Locator, type Page } from "@playwright/test";
import type { SideBlockDemoWindow } from "../../fixtures/side-blocks/demo-window";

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
  await expect.poll(() => verticalGap(first, second)).toBeCloseTo(base, 0);
  return { today, first, second, ids, base };
}

/**
 * Measures the physical gap left between two matching DOM boxes.
 *
 * @param first - Earlier block shell or component.
 * @param second - Following block shell or component.
 * @returns Vertical separation in CSS pixels, negative for overlaps.
 */
async function verticalGap(first: Locator, second: Locator) {
  const firstBox = (await first.boundingBox())!;
  const secondBox = (await second.boundingBox())!;
  return secondBox.y - firstBox.y - firstBox.height;
}

/**
 * Mounts two reserving columns and a flow column around adjacent root subtrees.
 *
 * @param roots - Root IDs supplied by the outline fixture.
 * @param roots.parent - First root receiving the two left items.
 * @param roots.following - Next root receiving the right and floating items.
 * @returns Live column registrations and the layout used to remove them after insertion.
 * @throws If the mounted Page rejects a column or item.
 */
function mountAdjacentColumns({ parent, following }: { parent: string; following: string }) {
  const { sideLayout, createElement, SideColumn, sideColumnStyle } = (window as SideBlockDemoWindow)
    .__rivtoDemo;
  const left = sideLayout.addColumn({
    render: () =>
      createElement(SideColumn, { style: sideColumnStyle("left", 280, 0), alignment: "after" }),
  });
  const right = sideLayout.addColumn({
    render: () =>
      createElement(SideColumn, { style: sideColumnStyle("right", 280, 0), alignment: "before" }),
  });
  const flow = sideLayout.addColumn({
    render: () =>
      createElement(SideColumn, {
        style: sideColumnStyle("right", 280, 0),
        alignment: "before",
        spacing: "flow",
      }),
  });
  left.append(parent, "Left bottom");
  left.prepend(parent, "Left top");
  right.append(following, "Right before");
  flow.append(following, "Floating");
  return { left, right, flow, sideLayout };
}

test("shares one 108px reservation across adjacent subtrees and splits it on insertion", async ({
  page,
}) => {
  const { today, first, second, ids, base } = await createOutline(page);
  const fixture = await page.evaluateHandle(mountAdjacentColumns, ids);
  const items = today.locator("[data-side-layout-item-id]");
  await expect(items).toHaveCount(4);
  await expect(items.locator("[data-side-block-resize]")).toHaveCount(0);
  await items.evaluateAll((elements) => {
    elements.forEach((element, index) => {
      element.style.height = `${[50, 50, 80, 300][index]}px`;
    });
  });
  await expect.poll(() => verticalGap(first, second)).toBeCloseTo(base + 108, 0);
  await expect
    .poll(() => verticalGap(first, today.getByText("Left top", { exact: true })))
    .toBeCloseTo(0, 0);
  await expect
    .poll(() => verticalGap(today.getByText("Right before", { exact: true }), second))
    .toBeCloseTo(0, 0);
  const id = await page.evaluate(({ pageRootId, following }) => {
    const { editor } = (window as SideBlockDemoWindow).__rivtoDemo;
    return editor.blocks.insertBlock(
      { type: "paragraph", content: "Inserted root" },
      { parentId: pageRootId, beforeId: following },
    ).id;
  }, ids);
  const middle = today.locator(`[data-block-id="${id}"]`).first();
  await expect.poll(() => verticalGap(first, middle)).toBeCloseTo(base + 108, 0);
  await expect.poll(() => verticalGap(middle, second)).toBeCloseTo(base + 80, 0);
  await fixture.evaluate(({ left, right, flow, sideLayout }) => {
    left.clear();
    sideLayout.removeColumn(right);
    sideLayout.removeColumn(flow);
  });
  await expect(items).toHaveCount(0);
  await expect.poll(() => verticalGap(first, middle)).toBeCloseTo(base, 0);
  await expect.poll(() => verticalGap(middle, second)).toBeCloseTo(base, 0);
});

test("stacks a final nested child before its parent at one centered subtree edge", async ({
  page,
}) => {
  const { today, first, second, ids, base } = await createOutline(page);
  await page.evaluate(({ parent, leaf }) => {
    const { sideLayout, createElement, SideColumn, sideColumnStyle } = (
      window as SideBlockDemoWindow
    ).__rivtoDemo;
    const center = sideLayout.addColumn({
      render: () =>
        createElement(SideColumn, {
          style: sideColumnStyle("center", "50%", -24),
          alignment: "after",
        }),
    });
    center.append(parent, "After parent");
    center.append(leaf, "After leaf");
  }, ids);
  const boundary = today.locator("[data-side-layout]").first();
  const parentItem = today.getByText("After parent", { exact: true });
  const childItem = today.getByText("After leaf", { exact: true });
  await expect(childItem).toBeVisible();
  await expect.poll(() => verticalGap(first, childItem)).toBeCloseTo(0, 0);
  await expect.poll(() => verticalGap(childItem, parentItem)).toBeCloseTo(8, 0);
  await expect.poll(() => verticalGap(parentItem, second)).toBeCloseTo(base, 0);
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
  await expect.poll(() => verticalGap(first, parentItem)).toBeCloseTo(0, 0);
  await expect.poll(() => verticalGap(parentItem, second)).toBeCloseTo(base, 0);
});

test("uses a plain item's full width above 960px and clips only to the actual viewport", async ({
  page,
}) => {
  await page.setViewportSize({ width: 3200, height: 1000 });
  await page.goto("/?sideBlocks=1");
  const today = page.locator('[data-journal-document="today"]');
  await expect(today.locator(".page-surface [data-block-content]").first()).toBeVisible();
  await page.evaluate(() => {
    const { editor, getSideBlockPage, sideLayout, createElement, SideColumn, sideColumnStyle } = (
      window as SideBlockDemoWindow
    ).__rivtoDemo;
    const { pageRootId } = getSideBlockPage(editor.getDocument())!;
    const column = sideLayout.addColumn({
      render: () =>
        createElement(SideColumn, { style: sideColumnStyle("right", 1030, 0), spacing: "flow" }),
    });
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
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(1440);
  await page.setViewportSize({ width: 3200, height: 1000 });
  await expect.poll(async () => (await item.boundingBox())?.width).toBeCloseTo(1030, 0);
});
