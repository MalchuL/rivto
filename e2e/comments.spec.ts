import { expect, test, type Page } from "@playwright/test";
import type { EditorSideRegistry, EditorSideRendererProps } from "@chulane/rivto-page";
import type { editorSidesExtension, getSideBlockPage, ReactEditorApi } from "@chulane/rivto-react";
import type { commentsExtension } from "../demo/src/extensions/comments/comments";
import { expectAligned } from "./fixtures/side-blocks/side-block";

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

test("edits a comment alongside its anchor and keeps it outside the page surface", async ({
  page,
}) => {
  await page.goto("/?sideBlocks=1");
  const document = page.locator('[data-journal-document="today"]');
  const content = document.locator("[data-block-content]").first();
  await content.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" /comment");
  await page.locator('[data-slash-command="comment.create"]').click();

  const anchor = content.locator("xpath=ancestor::*[@data-block-id][1]");
  const side = document.locator("[data-side-block-id]");
  const thread = side.locator("[data-comment-thread-id]");
  await expect(thread).toBeVisible();
  await expect(document.locator(".page-surface [data-comment-thread-id]")).toHaveCount(0);
  await expectAligned(anchor, side, "top");
  await thread.getByRole("textbox", { name: "New comment" }).fill("Please clarify");
  await thread.getByRole("button", { name: "Comment", exact: true }).click();
  await expect(thread).toContainText("Please clarify");
  await expect(thread).toContainText("Demo User");
  await expect
    .poll(async () => {
      const card = await side.boundingBox();
      const next = await document.locator("[data-block-content]").nth(1).boundingBox();
      return card && next ? next.y - (card.y + card.height) : -Infinity;
    })
    .toBeGreaterThanOrEqual(-1);
  const originalText = await content.textContent();
  await content.click();
  await page.keyboard.press("End");
  await page.keyboard.type("x");
  await expect(content).toHaveText(`${originalText}x`);
  await thread.getByRole("textbox", { name: "Reply to comment" }).fill("A reply");
  await thread.getByRole("button", { name: "Reply", exact: true }).click();
  await expect(thread).toContainText("A reply");
  await expectAligned(anchor, side, "top");
  await thread.getByRole("button", { name: "Edit", exact: true }).last().click();
  await thread.getByRole("textbox", { name: "Edit comment" }).fill("Edited reply");
  await thread.getByRole("button", { name: "Save" }).click();
  await expect(thread).toContainText("Edited reply");
  await thread.getByRole("button", { name: "Resolve" }).click();
  await expect(thread).toHaveAttribute("data-comment-resolved", "true");
  await thread.getByRole("button", { name: "Reopen" }).click();
  await thread.getByRole("button", { name: "Delete message" }).first().click();
  await expect(thread).toHaveCount(0);
  await page.locator('[data-editor-action="undo"]').first().click();
  await expect(thread).toContainText("Please clarify");
  await expect(thread).toContainText("Edited reply");
});

test("reserves space for multiple comments on the same block", async ({ page }) => {
  await page.goto("/?sideBlocks=1");
  const document = page.locator('[data-journal-document="today"]');
  const content = document.locator("[data-block-content]").first();
  for (let index = 0; index < 2; index += 1) {
    await content.click();
    await page.keyboard.press("End");
    await page.keyboard.type(" /comment");
    await page.locator('[data-slash-command="comment.create"]').click();
  }
  const comments = document.locator('[data-side-block-spacing="reserve"]');
  await expect(comments).toHaveCount(2);
  await expect
    .poll(async () => {
      const first = await comments.nth(0).boundingBox();
      const second = await comments.nth(1).boundingBox();
      const following = await document.locator("[data-block-content]").nth(1).boundingBox();
      return first && second && following
        ? Math.min(second.y - first.y - first.height, following.y - second.y - second.height)
        : -Infinity;
    })
    .toBeGreaterThanOrEqual(-1);
});

test("overlaps independently registered comments and notes on the same side", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const today = page.locator('[data-journal-document="today"]');
  const right = today.locator('[data-side-block-placement="right"]');
  const note = right.filter({ hasText: "A note on the right." });
  await expect(note).toBeVisible();
  const anchor = today
    .locator(".page-surface [data-block-content]")
    .first()
    .locator("xpath=ancestor::*[@data-block-id][1]");
  const handle = anchor.locator(":scope > .rivto-block-row .block-handle");
  await handle.hover();
  await handle.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Add comment", exact: true }).click();
  const comment = right.filter({ has: page.getByRole("region", { name: "Comment thread" }) });
  await expectAligned(anchor, comment, "top");
  await expectAligned(anchor, note);
  const boundary = (await today.locator("[data-side-layout]").boundingBox())!;
  const noteBounds = (await note.boundingBox())!;
  const commentBounds = (await comment.boundingBox())!;
  expect(noteBounds.x - (boundary.x + boundary.width)).toBeCloseTo(0, 0);
  expect(commentBounds.x - (boundary.x + boundary.width)).toBeCloseTo(0, 0);
  await expect
    .poll(async () => {
      const card = await comment.boundingBox();
      const noteBounds = await note.boundingBox();
      if (!card || !noteBounds) {
        return -Infinity;
      }
      const bottom = Math.min(card.y + card.height, noteBounds.y + noteBounds.height);
      return bottom - Math.max(card.y, noteBounds.y);
    })
    .toBeGreaterThan(1);
});

test("keeps a growing right-side comment aligned to the top of its anchor", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const today = page.locator('[data-journal-document="today"]');
  const pageContent = today.locator(".page-surface [data-block-content]");
  const surface = today.locator(".page-surface").first();
  await expect
    .poll(async () => (await pageContent.first().boundingBox())?.height)
    .toBeGreaterThan(30);
  const before = (await surface.boundingBox())!;
  const anchor = pageContent.nth(1).locator("xpath=ancestor::*[@data-block-id][1]");
  const row = anchor.locator(":scope > .rivto-block-row");
  const inlineMargins = () =>
    row.evaluate((element) => [element.style.marginTop, element.style.marginBottom]);
  const originalMargins = await inlineMargins();
  const handle = anchor.locator(":scope > .rivto-block-row .block-handle");
  await handle.hover();
  await handle.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Add comment", exact: true }).click();
  const side = today.locator("[data-side-block-id]").filter({
    has: page.locator("[data-comment-thread-id]"),
  });
  await expect(side).toHaveAttribute("data-side-block-placement", "right");
  await expect(side).toHaveAttribute("data-side-block-spacing", "reserve");
  const after = (await surface.boundingBox())!;
  expect({ x: after.x, width: after.width }).toEqual({ x: before.x, width: before.width });
  const commentBounds = (await side.boundingBox())!;
  expect(commentBounds.x).toBeGreaterThanOrEqual(after.x + after.width);
  const thread = side.locator("[data-comment-thread-id]");
  await thread.getByRole("textbox", { name: "New comment" }).fill("First comment");
  await thread.getByRole("button", { name: "Comment", exact: true }).click();
  for (const text of ["First reply", "Second reply", "Third reply"]) {
    await thread.getByRole("textbox", { name: "Reply to comment" }).fill(text);
    await thread.getByRole("button", { name: "Reply", exact: true }).click();
  }
  await expect(thread).toContainText("Third reply");
  await expectAligned(anchor, side, "top");
  await expect.poll(async () => (await inlineMargins())[0]).toBe(originalMargins[0]);
  await expect
    .poll(async () => {
      const comment = await side.boundingBox();
      const next = await pageContent.nth(2).boundingBox();
      return comment && next ? next.y - comment.y - comment.height : -Infinity;
    })
    .toBeGreaterThanOrEqual(-1);
  await thread.getByRole("button", { name: "Delete thread" }).click();
  await expect(thread).toHaveCount(0);
  await expect.poll(inlineMargins).toEqual(originalMargins);
});

test("comments on a selected canvas element outside the transformed viewport", async ({ page }) => {
  await page.goto("/?sideBlocks=1");
  await page.locator('[data-editor-mode="edgeless"]').click();
  const document = page.locator('[data-journal-document="today"]');
  const visual = document.locator('[data-edgeless-visual-kind="rectangle"]').first();
  await visual.click();
  await expect(visual).toHaveAttribute("data-selected", "true");
  const sidebar = document.getByRole("complementary", { name: "Comments" });
  await sidebar.getByRole("button", { name: "Comment on selection" }).click();
  const thread = sidebar.locator("[data-comment-thread-id]");
  await expect(thread).toBeVisible();
  await thread.getByRole("textbox", { name: "New comment" }).fill("Canvas feedback");
  await thread.getByRole("button", { name: "Comment", exact: true }).click();
  await expect(thread).toContainText("Canvas feedback");
  await expect(document.locator(".edgeless-viewport [data-comment-thread-id]")).toHaveCount(0);
  await page.locator('[data-editor-mode="block"]').click();
  await expect(document.locator("[data-comment-thread-id]")).toHaveCount(0);
  await page.locator('[data-editor-mode="edgeless"]').click();
  await expect(document.getByRole("complementary", { name: "Comments" })).toContainText(
    "Canvas feedback",
  );
});
