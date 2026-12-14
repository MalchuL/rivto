import type { Page } from "@playwright/test";
import type { DocumentEditorAPI } from "@chulane/rivto";
import type { getSideBlockPage as readSideBlockPage } from "../../demo/src/editor-sides/side-block-page";

/**
 * Replaces the authored Page content with the fixture blocks and shows them together in an Edgeless card.
 *
 * Retains a prepared Page root so the mounted panel still addresses the
 * selected blocks after the document is reduced to the fixture.
 *
 * @param page - Demo page containing the fixture document.
 * @param ids - Nonempty ordered list of existing block IDs to display.
 * @returns Resolves after switching to the canvas containing the card.
 * @throws If a fixture block is absent or reloading the document fails.
 */
export async function showCanvasCard(page: Page, ids: string[]): Promise<void> {
  await page.evaluate((ids) => {
    const { editor, getSideBlockPage } = (
      window as unknown as {
        __rivtoDemo: { editor: DocumentEditorAPI; getSideBlockPage: typeof readSideBlockPage };
      }
    ).__rivtoDemo;
    const snapshot = editor.dump();
    const blocks = ids.map((id) => {
      const block = editor.blocks.getBlock(id);
      if (!block) {
        throw new Error(`Missing canvas fixture block ${id}`);
      }
      return block;
    });
    const pageRoot = getSideBlockPage(editor.getDocument());
    const roots = pageRoot
      ? snapshot.blocks.map((root) =>
          root.id === pageRoot.pageRootId ? { ...root, children: blocks } : root,
        )
      : blocks;
    editor.load({ ...snapshot, blocks: roots, elements: [], rootElementIds: [] });
    editor.elements.insertElement({
      type: "block",
      zIndex: 0,
      frame: { x: 20, y: 20, width: 700, height: 500 },
      props: { startBlockId: ids[0], endBlockId: ids.at(-1) },
    });
  }, ids);
  await page.locator('[data-editor-mode="edgeless"]').click();
}
