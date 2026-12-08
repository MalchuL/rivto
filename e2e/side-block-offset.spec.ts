import type { EditorSideRegistry } from "@chulane/rivto-page";
import { expect, test, type Locator } from "@playwright/test";
import type { DocumentEditorAPI } from "@chulane/rivto";
import type { createEditableSideBlock, getSideBlockPage } from "@chulane/rivto-react";

/** Demo capabilities used to create cards with test-specific offsets. */
interface SideLayoutOffsetFixture {
  /** Document editor owning the anchor and cards. */
  readonly editor: DocumentEditorAPI;
  /** Registry shared with the mounted layout. */
  readonly editorSideRegistry: Pick<EditorSideRegistry, "register">;
  /** Creates a card and its editable content root. */
  readonly createEditableSideBlock: typeof createEditableSideBlock;
  /** Finds the page root used by the layout. */
  readonly getSideBlockPage: typeof getSideBlockPage;
}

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
        window as Window & { __rivtoDemo?: SideLayoutOffsetFixture }
      ).__rivtoDemo!;
      const pageRoot = getSideBlockPage(editor.getDocument())!.pageRootId;
      const anchorId = editor.blocks.getChildIds(pageRoot)[0]!;
      return (["left", "right"] as const).map((placement) => {
        const type = `test.offset-${placement}`;
        editorSideRegistry.register({
          type,
          render: () => "Offset fixture",
          layout: placement === "right" ? { offset: 24 } : undefined,
        });
        return createEditableSideBlock(editor, {
          type,
          anchorId,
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
