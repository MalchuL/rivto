import { expect, test, type Page } from "@playwright/test";
import type { EditorSideRegistry, EditorSideRendererProps } from "@chulane/rivto-page";
import type { editorSidesExtension, getSideBlockPage, ReactEditorApi } from "@chulane/rivto-react";
import type { commentsExtension } from "../demo/src/extensions/comments/comments";

/** Test-feature journal's live editor and optional extensions. */
interface CommentsDemoWindow extends Window {
  readonly __rivtoDemo: {
    readonly reactEditor: ReactEditorApi;
    readonly editorSideRegistry: Pick<
      EditorSideRegistry,
      "register" | "get" | "revision" | "subscribe"
    >;
    readonly editorSidesExtension: typeof editorSidesExtension;
    readonly commentsExtension: typeof commentsExtension;
    readonly getSideBlockPage: typeof getSideBlockPage;
  };
}

/**
 * Installs comment rendering independently of editable side blocks in the live test journal.
 *
 * @param page - Browser page with its unprepared journal already mounted.
 * @returns A browser handle for removing rendered threads and checking extension teardown.
 */
function installCustomComments(page: Page) {
  return page.evaluateHandle(() => {
    const {
      reactEditor,
      editorSideRegistry,
      editorSidesExtension,
      commentsExtension,
      getSideBlockPage,
    } = (window as unknown as CommentsDemoWindow).__rivtoDemo;
    const wasUnprepared = getSideBlockPage(reactEditor.getDocument()) === undefined;
    const pageWrappers = reactEditor.surfaces.getEditorWrappers("block").length;
    const canvasWrappers = reactEditor.surfaces.getEditorWrappers("edgeless").length;
    let removeThread: EditorSideRendererProps["remove"] | undefined;
    /**
     * Displays a persisted thread using the same host renderer in both surfaces.
     *
     * @param props - Thread and operations supplied by the mounted surface.
     * @returns The thread identity inspected by the browser test.
     */
    function CustomComment({ side, remove }: EditorSideRendererProps) {
      removeThread = remove;
      return `Custom ${side.id}`;
    }
    const removePage = reactEditor.extensions.install(
      editorSidesExtension({ registry: editorSideRegistry }),
    );
    const removeComments = reactEditor.extensions.install(
      commentsExtension({ registry: editorSideRegistry, component: CustomComment }),
    );
    return {
      wasUnprepared,
      removeThread: () => removeThread?.(),
      dispose: () => {
        removeComments();
        removePage();
        return {
          pageReleased: reactEditor.surfaces.getEditorWrappers("block").length === pageWrappers,
          canvasReleased:
            reactEditor.surfaces.getEditorWrappers("edgeless").length === canvasWrappers,
          rendererReleased: !editorSideRegistry.get("comment"),
          commandReleased: !reactEditor.slashCommands.get("comment.create"),
          menuReleased: !reactEditor.blockContextMenu.get("demo.add-comment"),
        };
      },
    };
  });
}

test("renders a custom comment on an ordinary Page and Edgeless and releases its registrations", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/?test_features=1");
  const journal = page.locator('[data-journal-document="today"]');
  await expect(journal.locator(".page-surface [data-block-content]").first()).toBeVisible();

  const fixture = await installCustomComments(page);

  expect(await fixture.evaluate((state) => state.wasUnprepared)).toBe(true);
  await journal.locator(".page-surface [data-block-content]").first().click();
  await page.keyboard.press("End");
  await page.keyboard.type(" /comment");
  await page.locator('[data-slash-command="comment.create"]').click();
  const thread = journal.locator("[data-side-block-id]");
  await expect(thread).toHaveCount(1);
  const threadText = `Custom ${await thread.getAttribute("data-side-block-id")}`;
  await expect(thread).toHaveText(threadText);
  await page.locator('[data-editor-mode="edgeless"]').click();
  const sidebar = journal.getByRole("complementary", { name: "Comments" });
  await expect(sidebar).toContainText(threadText);
  expect(await fixture.evaluate((state) => state.removeThread())).toBe(true);
  await expect(sidebar).not.toContainText(threadText);
  await expect(sidebar).toBeVisible();
  expect(await fixture.evaluate((state) => state.dispose())).toEqual({
    pageReleased: true,
    canvasReleased: true,
    rendererReleased: true,
    commandReleased: true,
    menuReleased: true,
  });
  await expect(sidebar).toHaveCount(0);
  await page.locator('[data-editor-mode="block"]').click();
  await expect(journal.locator("[data-side-layout]")).toHaveCount(0);
});
