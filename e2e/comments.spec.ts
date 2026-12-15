/** Comment creation, editing and layout in the journal and custom extension teardown on Page. */
import { expect, test, type Locator, type Page } from "@playwright/test";
import type { ReactEditorApi, getSideBlockPage, DocumentSideNodeStore } from "@chulane/rivto-react";
import type { commentsExtension } from "../demo/src/extensions/comments/comments";
import { expectAligned } from "./fixtures/side-blocks/layout";

/** Test-feature journal's live editor and optional extensions. */
type CommentsDemoWindow = typeof window & {
  readonly __rivtoDemo: {
    readonly reactEditor: ReactEditorApi;
    readonly sideNodeStore: Pick<DocumentSideNodeStore, "remove" | "getNode">;
    readonly commentsExtension: typeof commentsExtension;
    readonly getSideBlockPage: typeof getSideBlockPage;
  };
};

/** Browser operations bound to the journal and node store captured at installation. */
interface CustomCommentsFixture {
  /** Whether the journal had no prepared side-block roots before installation. */
  readonly wasUnprepared: boolean;
  /** Whether installation preserved the number of Edgeless wrappers. */
  readonly canvasUnchanged: boolean;

  /**
   * Removes the thread most recently rendered by the custom component.
   *
   * @returns Whether removal succeeded, or undefined before the first render.
   */
  removeThread(): boolean | undefined;

  /**
   * Undoes the last journal edit after removing the thread.
   *
   * @returns Requests restoration of the removed thread through journal history.
   */
  restoreThread(): void;

  /**
   * Checks the live store even after the renderer has been released.
   *
   * @param id - Persisted thread ID captured before removal.
   * @returns Whether a node still exists for this thread.
   */
  hasThread(id: string): boolean;

  /**
   * Uninstalls the custom comments extension without deleting its data.
   *
   * @returns Checks for restoration of the original wrapper count and removal of both actions.
   */
  dispose(): { pageReleased: boolean; commandReleased: boolean; menuReleased: boolean };
}

/**
 * Installs comment rendering independently of editable side blocks in the live test journal.
 *
 * The test owns the installation and calls dispose before inspecting the retained node.
 *
 * @param page - Browser page with its unprepared journal already mounted.
 * @returns Resolves to a browser handle for removing rendered threads and checking extension teardown.
 * @throws If the test route lacks the comments factory or extension installation fails.
 */
function installCustomComments(page: Page) {
  return page.evaluateHandle((): CustomCommentsFixture => {
    const { reactEditor, sideNodeStore, commentsExtension, getSideBlockPage } = (
      window as CommentsDemoWindow
    ).__rivtoDemo;
    const wasUnprepared = getSideBlockPage(reactEditor.getDocument()) === undefined;
    const pageWrappers = reactEditor.surfaces.getEditorWrappers("block").length;
    const canvasWrappers = reactEditor.surfaces.getEditorWrappers("edgeless").length;
    let removeThread: (() => boolean) | undefined;
    /**
     * Displays a persisted thread using the host renderer on Page.
     *
     * @param props - Thread identity supplied by the mounted column.
     * @param props.id - Current persisted node ID used to remove this thread.
     * @returns The thread identity inspected by the browser test.
     */
    function CustomComment({ id }: { id: string }) {
      removeThread = () => sideNodeStore.remove(id);
      return `Custom ${id}`;
    }
    const removeComments = reactEditor.extensions.install(
      commentsExtension({ component: CustomComment }),
    );
    return {
      wasUnprepared,
      canvasUnchanged: reactEditor.surfaces.getEditorWrappers("edgeless").length === canvasWrappers,
      removeThread: () => removeThread?.(),
      restoreThread: () => reactEditor.history.undo(),
      hasThread: (id) => !!sideNodeStore.getNode(id),
      dispose: () => {
        removeComments();
        return {
          pageReleased: reactEditor.surfaces.getEditorWrappers("block").length === pageWrappers,
          commandReleased: !reactEditor.slashCommands.get("comment.create"),
          menuReleased: !reactEditor.blockContextMenu.get("demo.add-comment"),
        };
      },
    };
  });
}

/**
 * Opens a comment at the end of a writing block using the registered slash command.
 *
 * @param content - Editable content of the intended anchor in today's journal.
 * @returns Resolves after clicking the command, before waiting for a rendered thread.
 * @throws If the block or command cannot be clicked.
 */
async function createCommentWithSlashCommand(content: Locator): Promise<void> {
  const page = content.page();
  await content.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" /comment");
  await page.locator('[data-slash-command="comment.create"]').click();
}

test("renders a custom comment on an ordinary Page and releases its registrations", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/?test_features=1");
  const journal = page.locator('[data-journal-document="today"]');
  await expect(journal.locator(".page-surface [data-block-content]").first()).toBeVisible();

  const fixture = await installCustomComments(page);

  expect(await fixture.evaluate((state) => state.wasUnprepared)).toBe(true);
  expect(await fixture.evaluate((state) => state.canvasUnchanged)).toBe(true);
  await createCommentWithSlashCommand(
    journal.locator(".page-surface [data-block-content]").first(),
  );
  const thread = journal.locator("[data-side-block-id]");
  await expect(thread).toHaveCount(1);
  const id = (await thread.getAttribute("data-side-block-id"))!;
  const threadText = `Custom ${id}`;
  await expect(thread).toHaveText(threadText);
  expect(await fixture.evaluate((state) => state.removeThread())).toBe(true);
  await expect(thread).toHaveCount(0);
  await fixture.evaluate((state) => state.restoreThread());
  await expect(thread).toHaveText(threadText);
  expect(await fixture.evaluate((state) => state.dispose())).toEqual({
    pageReleased: true,
    commandReleased: true,
    menuReleased: true,
  });
  await expect(thread).toHaveCount(0);
  expect(await fixture.evaluate((state, id) => state.hasThread(id), id)).toBe(true);
  await expect(journal.locator("[data-side-layout]")).toHaveCount(1);
});

test("edits a comment alongside its anchor and keeps it outside the page surface", async ({
  page,
}) => {
  await page.goto("/?sideBlocks=1");
  const journal = page.locator('[data-journal-document="today"]');
  const content = journal.locator("[data-block-content]").first();
  await createCommentWithSlashCommand(content);

  const anchor = content.locator("xpath=ancestor::*[@data-block-id][1]");
  const side = journal.locator("[data-side-block-id]");
  const thread = side.locator("[data-comment-thread-id]");
  await expect(thread).toBeVisible();
  await expect(journal.locator(".page-surface [data-comment-thread-id]")).toHaveCount(0);
  await expectAligned(anchor, side, "top");
  await thread.getByRole("textbox", { name: "New comment" }).fill("Please clarify");
  await thread.getByRole("button", { name: "Comment", exact: true }).click();
  await expect(thread).toContainText("Please clarify");
  await expect(thread).toContainText("Demo User");
  await expect
    .poll(async () => {
      const card = await side.boundingBox();
      const next = await journal.locator("[data-block-content]").nth(1).boundingBox();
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
  const journal = page.locator('[data-journal-document="today"]');
  const content = journal.locator("[data-block-content]").first();
  for (let index = 0; index < 2; index += 1) {
    await createCommentWithSlashCommand(content);
  }
  const comments = journal.locator('[data-side-block-spacing="reserve"]');
  await expect(comments).toHaveCount(2);
  await expect
    .poll(async () => {
      const first = await comments.nth(0).boundingBox();
      const second = await comments.nth(1).boundingBox();
      const following = await journal.locator("[data-block-content]").nth(1).boundingBox();
      return first && second && following
        ? Math.min(second.y - first.y - first.height, following.y - second.y - second.height)
        : -Infinity;
    })
    .toBeGreaterThanOrEqual(-1);
});

/**
 * Adds a comment from the context menu of the anchor's own row.
 *
 * @param anchor - Block shell whose handle opens the menu.
 * @returns Resolves after clicking Add comment in the page-level menu.
 * @throws If the row handle or comment action is unavailable.
 */
async function addCommentFromMenu(anchor: Locator): Promise<void> {
  const page = anchor.page();
  const handle = anchor.locator(":scope > .rivto-block-row .block-handle");
  await handle.hover();
  await handle.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Add comment", exact: true }).click();
}

/**
 * Checks the same eight-pixel gap before and after the column switches to stacked layout.
 *
 * @param note - Existing first item in the right column.
 * @param comment - Thread added to the same anchor.
 * @returns Resolves when both boxes are visible and their vertical gap rounds to eight CSS pixels.
 * @throws If the gap fails to settle within the assertion timeout.
 */
async function expectCommentBelowNote(note: Locator, comment: Locator): Promise<void> {
  await expect
    .poll(async () => {
      const first = await note.boundingBox();
      const second = await comment.boundingBox();
      return first && second ? second.y - first.y - first.height : -Infinity;
    })
    .toBeCloseTo(8, 0);
}

test("stacks a comment after the existing note in the right column", async ({ page }) => {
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
  await addCommentFromMenu(anchor);
  const comment = right.filter({ has: page.getByRole("region", { name: "Comment thread" }) });
  await expectAligned(anchor, note, "top");
  await expect(note).toHaveAttribute("data-side-column-id", "right");
  await expect(comment).toHaveAttribute("data-side-column-id", "right");
  await expectCommentBelowNote(note, comment);
  const boundary = (await today.locator("[data-side-layout]").boundingBox())!;
  for (const card of [note, comment]) {
    expect((await card.boundingBox())!.x).toBeCloseTo(boundary.x + boundary.width, 0);
  }
  await page.setViewportSize({ width: 375, height: 900 });
  await expect(comment).toHaveCSS("position", "static");
  await expect(note).toHaveCSS("position", "static");
  await expectCommentBelowNote(note, comment);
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
  /**
   * Reads the anchor's inline margins again after thread growth or deletion.
   *
   * @returns Resolves to the current top and bottom declarations, empty when unset.
   */
  const inlineMargins = () =>
    anchor.evaluate((element) => [element.style.marginTop, element.style.marginBottom]);
  const originalMargins = await inlineMargins();
  await addCommentFromMenu(anchor);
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

test("selecting a canvas element does not expose a comment action", async ({ page }) => {
  await page.goto("/?sideBlocks=1");
  await page.locator('[data-editor-mode="edgeless"]').click();
  const journal = page.locator('[data-journal-document="today"]');
  const visual = journal.locator('[data-edgeless-visual-kind="rectangle"]').first();
  await visual.click();
  await expect(visual).toHaveAttribute("data-selected", "true");
  await expect(journal.getByRole("complementary", { name: "Comments" })).toHaveCount(0);
  await expect(journal.getByRole("button", { name: "Comment on selection" })).toHaveCount(0);
  await expect(journal.locator("[data-comment-thread-id]")).toHaveCount(0);
});
