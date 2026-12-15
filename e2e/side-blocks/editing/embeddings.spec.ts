/** Editing and resolving references to side blocks across editor occurrences and documents. */
import { expect, test, type Locator } from "@playwright/test";
import type {
  EditorStorage,
  getSideBlockPage,
  createEditableSideBlock,
} from "@chulane/rivto-react";
import type { SideBlockDemoWindow } from "../../fixtures/side-blocks/demo-window";

/**
 * Deletes the original block and then its entire note, undoing each deletion separately.
 *
 * @param side - Source note containing the referenced paragraph.
 * @param noteId - Persisted ID captured before reloading the document.
 * @param embedded - Page occurrence showing the missing-reference status.
 * @param target - Editable text inside the reference.
 * @returns Resolves after both undo operations restore the edited text.
 * @throws If either deletion or restoration fails to update the reference.
 */
async function expectReferenceDeletionAndUndo(
  side: Locator,
  noteId: string | null,
  embedded: Locator,
  target: Locator,
): Promise<void> {
  const page = side.page();
  await page.evaluate((id) => {
    const doc = window.__rivtoDemo.editor.getDocument();
    const note = doc.pluginData.getField<{ data: { rootBlockId: string } }>("editor_sides", [
      "nodes",
      id!,
    ])!;
    window.__rivtoDemo.editor.blocks.removeBlock(doc.blocks.getChildIds(note.data.rootBlockId)[0]!);
  }, noteId);
  await expect(embedded.getByRole("status")).toHaveText("Referenced block was deleted.");
  await page.evaluate(() => window.__rivtoDemo.editor.history.undo());
  await expect(target).toHaveText("Edited through reference");
  await side.locator("[data-side-note]").hover();
  await side.getByRole("button", { name: "Delete note" }).click();
  await expect(embedded.getByRole("status")).toHaveText("Referenced block was deleted.");
  await page.evaluate(() => window.__rivtoDemo.editor.history.undo());
  await expect(target).toHaveText("Edited through reference");
}

/**
 * Copies the source card as an embedding and pastes it into the first authored row.
 *
 * @param side - Source note with a single card.
 * @param original - Source paragraph to fill before copying the reference.
 * @returns Resolves to the embedded surface and its editable target after the text appears.
 * @throws If clipboard access fails or the pasted reference does not resolve.
 */
async function pasteSideReference(side: Locator, original: Locator) {
  const page = side.page();
  await original.fill("Referenced side content");
  await side.locator("[data-side-block-card]").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Copy block embedding", exact: true }).click();
  const pageInput = page
    .locator('[data-journal-document="today"] .page-surface [data-block-content]')
    .first();
  await pageInput.click();
  await page.keyboard.press("End");
  await page.keyboard.press("ControlOrMeta+v");
  const embedded = page
    .locator('[data-journal-document="today"] .page-surface .rivto-embedded-surface')
    .first();
  const target = embedded.getByRole("textbox", { name: "Markdown block content" }).first();
  await expect(target).toHaveText("Referenced side content");
  return { embedded, target };
}

test("copies an embedding of a side block and edits its original through the reference", async ({
  page,
  context,
  browserName,
}) => {
  if (browserName === "chromium") {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  const noteId = await side.getAttribute("data-side-block-id");
  const original = side.getByRole("textbox", { name: "Markdown block content" });
  const { embedded, target } = await pasteSideReference(side, original);
  await target.fill("Edited through reference");
  await expect(original).toHaveText("Edited through reference");
  await page.evaluate(() => {
    const editor = window.__rivtoDemo.editor;
    editor.load(editor.dump());
  });
  await expect(target).toHaveText("Edited through reference");
  await expect(original).toHaveText("Edited through reference");
  await expectReferenceDeletionAndUndo(side, noteId, embedded, target);
  await expect(side).toHaveAttribute("data-side-block-id", noteId!);
  await page.evaluate((id) => {
    const editor = window.__rivtoDemo.editor;
    const note = editor
      .getDocument()
      .pluginData.getField<{ id: string; blockAnchorId: string }[]>("editor_sides", "order")!
      .find((item) => item.id === id)!;
    editor.blocks.removeBlock(note.blockAnchorId);
  }, noteId);
  await expect(side).toBeHidden();
  await expect(target).toHaveText("Edited through reference");
  await target.fill("Edited while card is unmounted");
  await expect
    .poll(() =>
      page.evaluate((id) => {
        const doc = window.__rivtoDemo.editor.getDocument();
        const note = doc.pluginData.getField<{ data: { rootBlockId: string } }>("editor_sides", [
          "nodes",
          id!,
        ])!;
        return doc.blocks.getBlockNode(doc.blocks.getChildIds(note.data.rootBlockId)[0]!)?.content;
      }, noteId),
    )
    .toBe("Edited while card is unmounted");
});

/** Inspection handle exposed by the multi-document browser fixture. */
interface SideBlockDocumentsDemo {
  /** Editors acquired for each open document pane. */
  readonly editor: EditorStorage;
  /** Reads the scoped roots prepared when a document pane opens. */
  readonly getSideBlockPage: typeof getSideBlockPage;
  /** Creates renderer-backed content in an open document. */
  readonly createEditableSideBlock: typeof createEditableSideBlock;
}

/** Browser window for the route containing separate source and references panes. */
type SideBlockDocumentsWindow = typeof window & {
  readonly __rivtoDocuments: SideBlockDocumentsDemo;
};

/**
 * Creates a side reference whose block ID also exists in the receiving document.
 *
 * Both editors belong to the multi-document demo and remain open during insertion.
 *
 * @returns ID of the embedding in the references document.
 * @throws If either editor or its prepared Page is unavailable.
 */
function createCrossDocumentReference(): string {
  const demo = (window as SideBlockDocumentsWindow).__rivtoDocuments;
  const storage = demo.editor;
  const source = storage.getEditor("source")!;
  const target = storage.getEditor("references")!;
  const blockId = "side-reference-collision";
  const sourcePage = demo.getSideBlockPage(source.getDocument())!;
  const targetPage = demo.getSideBlockPage(target.getDocument())!;
  const blockAnchorId = source.blocks.getChildIds(sourcePage.pageRootId)[0]!;
  demo.createEditableSideBlock(source, {
    blockAnchorId,
    type: "note",
    columnId: "left-notes",
    container: {
      id: "side-reference-root",
      type: "demo.side-note-container",
      children: [{ id: blockId, type: "paragraph", content: "Source side block" }],
    },
  });
  target.blocks.insertBlock(
    {
      id: blockId,
      type: "paragraph",
      content: "Different document block",
    },
    { parentId: targetPage.pageRootId },
  );
  return target.blocks.insertBlock(
    {
      type: "embedding",
      props: {
        targetDocumentId: "source",
        targetBlockId: blockId,
      },
    },
    { parentId: targetPage.pageRootId },
  ).id;
}

test("resolves a side-block reference in its source document when another document has the same block ID", async ({
  page,
}) => {
  await page.goto(`/?embeddings=1&sideBlocks=1&room=${crypto.randomUUID()}`);
  await expect(
    page.locator('[data-document-pane="source"] [data-block-content]').first(),
  ).toHaveText("Source text");
  const referenceId = await page.evaluate(createCrossDocumentReference);
  const reference = page.locator(
    `[data-document-pane="references"] [data-block-id="${referenceId}"]`,
  );
  const embedded = reference
    .locator(".rivto-embedded-surface")
    .getByRole("textbox", { name: "Markdown block content" });
  await expect(embedded).toHaveText("Source side block");
  await page.getByRole("button", { name: "Close source", exact: true }).click();
  await expect(page.locator('[data-document-pane="source"]')).toHaveCount(0);
  await expect(embedded).toHaveText("Source side block");
  await embedded.fill("Edited source side block");
  await expect
    .poll(() =>
      page.evaluate(() => {
        const storage = (window as SideBlockDocumentsWindow).__rivtoDocuments.editor;
        return storage.getEditor("source")!.blocks.getBlockNode("side-reference-collision")
          ?.content;
      }),
    )
    .toBe("Edited source side block");
  await expect(
    page
      .locator(
        '[data-document-pane="references"] [data-block-id="side-reference-collision"] [data-block-content]',
      )
      .first(),
  ).toHaveText("Different document block");
});

test("rejects a recursive reference to a side-owned block", async ({ page }) => {
  await page.goto("/");
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  const noteId = await side.getAttribute("data-side-block-id");
  await page.evaluate((id) => {
    const doc = window.__rivtoDemo.editor.getDocument();
    const note = doc.pluginData.getField<{ data: { rootBlockId: string } }>("editor_sides", [
      "nodes",
      id!,
    ])!;
    const editor = window.__rivtoDemo.editor;
    editor.blocks.removeBlock(doc.blocks.getChildIds(note.data.rootBlockId)[0]!);
    editor.blocks.insertBlock(
      {
        id: "recursive-side-reference",
        type: "embedding",
        props: { targetDocumentId: doc.id, targetBlockId: "recursive-side-reference" },
      },
      { parentId: note.data.rootBlockId },
    );
  }, noteId);
  await expect(side.getByRole("status")).toHaveText("Recursive block reference.");
});

test("reports a missing side reference and renders it when its target appears", async ({
  page,
}) => {
  await page.goto("/");
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  const noteId = await side.getAttribute("data-side-block-id");
  const referenceId = await page.evaluate(() => {
    const demo = (window as SideBlockDemoWindow).__rivtoDemo;
    const editor = demo.editor;
    const { pageRootId } = demo.getSideBlockPage(editor.getDocument())!;
    return editor.blocks.insertBlock(
      {
        type: "embedding",
        props: {
          targetDocumentId: editor.getDocument().id,
          targetBlockId: "late-side-target",
        },
      },
      { parentId: pageRootId },
    ).id;
  });
  const reference = page.locator(
    `[data-journal-document="today"] .page-surface [data-block-id="${referenceId}"]`,
  );
  await expect(reference.getByRole("status")).toHaveText("Referenced block is unavailable.");
  await page.evaluate((id) => {
    const doc = window.__rivtoDemo.editor.getDocument();
    const note = doc.pluginData.getField<{ data: { rootBlockId: string } }>("editor_sides", [
      "nodes",
      id!,
    ])!;
    window.__rivtoDemo.editor.blocks.insertBlock(
      {
        id: "late-side-target",
        type: "paragraph",
        content: "Restored target",
      },
      { parentId: note.data.rootBlockId },
    );
  }, noteId);
  await expect(
    reference
      .locator(".rivto-embedded-surface")
      .getByRole("textbox", { name: "Markdown block content" }),
  ).toHaveText("Restored target");
});

test("does not render an anchor's side content in its embedding", async ({ page }) => {
  await page.goto("/?test_features=1&sideBlocks=1");
  const today = page.locator('[data-journal-document="today"]');
  const embedded = today.locator(".rivto-embedded-surface").first();
  await expect(embedded.locator("[data-block-id]")).toHaveCount(5);
  const fixture = await page.evaluate(() => {
    const demo = (window as SideBlockDemoWindow).__rivtoDemo;
    const editor = demo.editor;
    const { pageRootId } = demo.getSideBlockPage(editor.getDocument())!;
    const embedding = editor.blocks
      .getChildIds(pageRootId)
      .map((id) => editor.blocks.getBlockNode(id))
      .find((block) => block?.type === "embedding")!;
    const blockAnchorId = String(embedding.props.targetBlockId);
    const note = demo.createEditableSideBlock(editor, {
      blockAnchorId,
      type: "note",
      columnId: "right",
      container: {
        type: "demo.side-note-container",
        children: [{ type: "paragraph", content: "outside embedding" }],
      },
    });
    return { blockAnchorId, noteId: note.id };
  });
  await expect(today.locator(`[data-side-block-id="${fixture.noteId}"]`)).toBeVisible();
  await expect(today.locator(`[data-block-id="${fixture.blockAnchorId}"]`).first()).toBeVisible();
  await expect(embedded.locator("[data-side-block-id]")).toHaveCount(0);
  await expect(embedded.locator("[data-side-layout]")).toHaveCount(0);
  await embedded.locator("[data-block-content]").first().click();
  await page.keyboard.press("End");
  await page.keyboard.type(" /comment");
  await expect(page.locator('[data-slash-command="comment.create"]')).toHaveCount(0);
});
