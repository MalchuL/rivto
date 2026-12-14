import type { Frame, Locator, Page } from "@playwright/test";
import type { DocumentEditorAPI } from "@chulane/rivto";
import type { getSideBlockPage as readSideBlockPage } from "../../demo/src/editor-sides/side-block-page";
import { blockIdSelector } from "../dom-markers";

/**
 * Resolves a seeded HTML widget to its existing block or element DOM identity.
 *
 * The authored blocks may belong to a prepared Page root inside the document.
 *
 * @param page - Demo page with an active editor.
 * @param sample - Value of the sample property used by the demo seed.
 * @param kind - Model collection containing the widget. Defaults to blocks.
 * @returns The locator for the node's mounted occurrence.
 * @throws If the demo document has no matching sample.
 */
export async function htmlSample(
  page: Page,
  sample: string,
  kind: "block" | "element" = "block",
): Promise<Locator> {
  await page.waitForFunction(() => "__rivtoDemo" in window);
  const id = await page.evaluate(
    ({ sample, kind }) => {
      const { editor, getSideBlockPage } = (
        window as unknown as {
          __rivtoDemo: {
            editor: DocumentEditorAPI;
            getSideBlockPage?: typeof readSideBlockPage;
          };
        }
      ).__rivtoDemo;
      if (kind === "element") {
        return editor.elements.getElementNodes().find((node) => node.props.sample === sample)?.id;
      }
      const page = getSideBlockPage?.(editor.getDocument());
      const blockIds = page
        ? editor.blocks.getChildIds(page.pageRootId)
        : editor.blocks.getRootIds();
      return blockIds.find((id) => editor.blocks.getBlockNode(id)?.props.sample === sample);
    },
    { sample, kind },
  );
  if (!id) {
    throw new Error(`Missing HTML ${kind} sample: ${sample}`);
  }
  return page.locator(
    kind === "block" ? blockIdSelector(id) : `[data-edgeless-object-id=${JSON.stringify(id)}]`,
  );
}

/**
 * Gets the current browser Frame for one iframe locator.
 *
 * @param iframe - Locator resolving to the iframe in the desired node occurrence.
 * @returns The frame attached to the located iframe.
 * @throws If the element is unavailable or has no frame.
 */
export async function attachedFrame(iframe: Locator): Promise<Frame> {
  const element = await iframe.elementHandle();
  if (!element) {
    throw new Error("Missing HTML widget iframe");
  }
  try {
    const frame = await element.contentFrame();
    if (!frame) {
      throw new Error("Missing HTML widget frame");
    }
    return frame;
  } finally {
    await element.dispose();
  }
}
