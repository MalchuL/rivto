/** Panel-scoped fixture insertion for the authored Page in the main demo. */
import type { Page } from "@playwright/test";
import type { EditorBlock, EditorBlockInput } from "@chulane/rivto";
import type { ReactEditorApi } from "@chulane/rivto-react";

/** Panel lookup from the main demo's browser inspection handle. */
export type DemoPageWindow = typeof window & {
  /** Inspection handle supplied by the mounted notebook. */
  readonly __rivtoDemo: {
    /** Default panel lookup for authored content, excluding auxiliary side editors. */
    readonly reactEditor: { readonly panels: Pick<ReactEditorApi["panels"], "getDefault"> };
  };
};

/**
 * Waits for the main demo to register its authored Page panel.
 *
 * @param page - Demo page in Page mode.
 * @returns Resolves once panel-scoped commands can address the authored Page.
 * @throws If the default panel does not mount before the browser wait times out.
 */
export async function waitForAuthoredPagePanel(page: Page): Promise<void> {
  await page.waitForFunction(() =>
    Boolean((window as DemoPageWindow).__rivtoDemo?.reactEditor.panels.getDefault()),
  );
}

/**
 * Inserts a fixture block into the authored Page.
 *
 * @param page - Demo page in Page mode.
 * @param input - Block and optional children to insert.
 * @param atStart - Whether to prepend before existing content. Defaults to append.
 * @returns The inserted block snapshot with its assigned IDs.
 * @throws If the panel disappears or rejects the insertion.
 */
export async function insertDemoPageBlock(
  page: Page,
  input: EditorBlockInput,
  atStart = false,
): Promise<EditorBlock> {
  await waitForAuthoredPagePanel(page);
  return page.evaluate(
    ({ input, atStart }) => {
      const blocks = (window as DemoPageWindow).__rivtoDemo.reactEditor.panels.getDefault()?.blocks;
      if (!blocks) {
        throw new Error("Authored Page panel is not mounted");
      }
      return blocks.insertBlock(
        input,
        atStart ? { parentId: null, beforeId: blocks.getRootIds()[0] } : undefined,
      );
    },
    { input, atStart },
  );
}
