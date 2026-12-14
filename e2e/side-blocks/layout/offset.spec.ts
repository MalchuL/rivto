import { expect, test, type Locator } from "@playwright/test";
import type { SideBlockDemoWindow } from "../../fixtures/side-blocks/types";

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
  test(`keeps configured and host side-block offsets independent with ${repeat} section(s)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(repeat === 1 ? "/" : `/?repeat=${repeat}`);
    const editor = page.locator('[data-journal-document="today"] [data-side-layout]');
    await expect(editor).toBeVisible();
    const [leftId, rightId] = await page.evaluate(() => {
      const { editor, editorSideRegistry, createEditableSideBlock, getSideBlockPage } = (
        window as SideBlockDemoWindow
      ).__rivtoDemo;
      const pageRoot = getSideBlockPage(editor.getDocument())!.pageRootId;
      const blockAnchorId = editor.blocks.getChildIds(pageRoot)[0]!;
      return (["left", "right"] as const).map((placement) => {
        const type = `test.offset-${placement}`;
        editorSideRegistry.register({
          type,
          render: () => "Offset fixture",
          layout: placement === "right" ? { offset: 24 } : undefined,
        });
        return createEditableSideBlock(editor, {
          type,
          blockAnchorId,
          placement,
          spacing: "flow",
          container: { type: "demo.side-note-container", children: [] },
        }).id;
      });
    });
    const left = editor.locator(`[data-side-block-id="${leftId}"]`);
    const right = editor.locator(`[data-side-block-id="${rightId}"]`);
    await expect(left).toBeVisible();
    await expect(right).toBeVisible();
    await expect.poll(() => sideGaps(editor, left, right)).toEqual({ left: 16, right: 24 });

    await editor.evaluate((element) => {
      (element as HTMLElement).style.setProperty("--rivto-side-block-gap", "40px");
    });
    await expect.poll(() => sideGaps(editor, left, right)).toEqual({ left: 40, right: 24 });
  });
}
