/** Independent column offsets on the default journal and a repeated document. */
import { expect, test, type Locator } from "@playwright/test";
import type { SideBlockDemoWindow } from "../../fixtures/side-blocks/demo-window";

/**
 * Measures each note's nearest edge from the editor boundary.
 *
 * @param editor - Mounted side-block boundary.
 * @param left - Visible note in the left column.
 * @param right - Visible note in the right column.
 * @returns Signed left and right gaps in CSS pixels, or null before layout settles.
 */
async function sideGaps(
  editor: Locator,
  left: Locator,
  right: Locator,
): Promise<{ readonly left: number; readonly right: number } | null> {
  const editorBounds = await editor.boundingBox();
  const leftBounds = await left.boundingBox();
  const rightBounds = await right.boundingBox();
  if (!editorBounds || !leftBounds || !rightBounds) {
    return null;
  }
  return {
    left: editorBounds.x - leftBounds.x - leftBounds.width,
    right: rightBounds.x - editorBounds.x - editorBounds.width,
  };
}

for (const repeat of [1, 200]) {
  test(`keeps default and configured column offsets independent with ${repeat} section(s)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(repeat === 1 ? "/" : `/?repeat=${repeat}`);
    const editor = page.locator('[data-journal-document="today"] [data-side-layout]');
    await expect(editor).toBeVisible();
    const fixture = await page.evaluateHandle(() => {
      const { editor, sideLayout, createElement, SideColumn, sideColumnStyle, getSideBlockPage } = (
        window as SideBlockDemoWindow
      ).__rivtoDemo;
      const pageRoot = getSideBlockPage(editor.getDocument())!.pageRootId;
      const blockAnchorId = editor.blocks.getChildIds(pageRoot)[0]!;
      const left = sideLayout.addColumn({
        render: () =>
          createElement(SideColumn, { style: sideColumnStyle("left", 280, 0), spacing: "flow" }),
      });
      const right = sideLayout.addColumn({
        render: () =>
          createElement(SideColumn, { style: sideColumnStyle("right", 280, 24), spacing: "flow" }),
      });
      left.append(blockAnchorId, "Left fixture");
      right.append(blockAnchorId, "Right fixture");
      return () => {
        sideLayout.removeColumn(left);
        const replacement = sideLayout.addColumn({
          render: () =>
            createElement(SideColumn, { style: sideColumnStyle("left", 280, 40), spacing: "flow" }),
        });
        replacement.append(blockAnchorId, "Left fixture");
      };
    });
    const left = editor.getByText("Left fixture", { exact: true });
    const right = editor.getByText("Right fixture", { exact: true });
    await expect(left).toBeVisible();
    await expect(right).toBeVisible();
    await expect.poll(() => sideGaps(editor, left, right)).toEqual({ left: 0, right: 24 });
    await fixture.evaluate((replaceLeft) => replaceLeft());
    await expect.poll(() => sideGaps(editor, left, right)).toEqual({ left: 40, right: 24 });
  });
}
