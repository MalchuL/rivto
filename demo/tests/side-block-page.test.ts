import assert from "node:assert/strict";
import test from "node:test";
import { SideLayoutController } from "@chulane/rivto-page";
import { YjsDoc } from "@chulane/crdt-doc";
import { DocumentModelImpl, type BlockInput } from "@chulane/document-model";
import {
  createDocumentEditor,
  type BlockStructuralBehavior,
  type BlockStructuralMoveContext,
} from "@chulane/rivto";
import {
  createEditableSideBlock,
  createSideBlockStore,
  getSideBlockPage,
  prepareSideBlockPage,
  SIDE_BLOCK_PAGE_TYPE,
  SIDE_BLOCK_STORAGE_TYPE,
  DocumentSideNodeStore,
} from "@chulane/rivto-react";

/** Movement policy proving page initialization does not use interactive drag permission. */
class RejectParagraphMove implements BlockStructuralBehavior {
  /**
   * Selects authored paragraphs for the test movement veto.
   *
   * @param block - Candidate source or receiving block.
   * @returns Whether this policy applies to the paragraph type.
   */
  isAvailable(block: BlockInput): boolean {
    return block.type === "paragraph";
  }

  /**
   * Rejects interactive movement of every selected paragraph.
   *
   * @param _context - Candidate sources and destination, unused by this fixed veto.
   * @returns Always false so editor movement policy cannot initialize topology.
   */
  canMove(_context: BlockStructuralMoveContext): boolean {
    return false;
  }
}

/**
 * Creates an editor with the document types used by the demo's prepared page.
 *
 * @returns Core editor and its locally owned test document.
 */
function createSideBlockEditor() {
  const document = new DocumentModelImpl(new YjsDoc(crypto.randomUUID()));
  const editor = createDocumentEditor({ document });
  for (const type of ["paragraph", SIDE_BLOCK_PAGE_TYPE, SIDE_BLOCK_STORAGE_TYPE]) {
    editor.blockRegistry.defineBlock({ type, title: type });
  }
  return { editor, document };
}

test("prepares one page and storage topology while preserving authored root order", async () => {
  const { editor, document } = createSideBlockEditor();
  const first = editor.blocks.insertBlock({ id: "authored-first", type: "paragraph" });
  const second = editor.blocks.insertBlock({ id: "authored-second", type: "paragraph" });

  const topology = prepareSideBlockPage(editor);

  assert.deepEqual(prepareSideBlockPage(editor), topology);
  assert.deepEqual(editor.blocks.getRootIds(), [topology.pageRootId, topology.storageRootId]);
  assert.deepEqual(editor.blocks.getChildIds(topology.pageRootId), [first.id, second.id]);
  assert.deepEqual(editor.blocks.getBlockNode(topology.pageRootId)?.type, SIDE_BLOCK_PAGE_TYPE);
  assert.deepEqual(
    editor.blocks.getBlockNode(topology.storageRootId)?.type,
    SIDE_BLOCK_STORAGE_TYPE,
  );
  assert.deepEqual(getSideBlockPage(editor.getDocument()), topology);

  await editor.destroy();
  await document.destroy();
});

test("runs creation processors once and bypasses interactive move rejection during preparation", async () => {
  const { editor, document } = createSideBlockEditor();
  const authored = editor.blocks.insertBlock({ id: "authored", type: "paragraph" });
  let processed = 0;
  const releaseProcessor = editor.blocks.registerProcessor({
    id: "test.side-block-once",
    priority: 100,
    /**
     * Marks only topology and exact note fixture blocks on each processing pass.
     *
     * @param block - Candidate creation input from the shared block pipeline.
     * @returns Marked copy for relevant fixtures, or the unchanged input.
     */
    processor: (block) => {
      if (
        block.type !== SIDE_BLOCK_PAGE_TYPE &&
        block.type !== SIDE_BLOCK_STORAGE_TYPE &&
        !block.id?.startsWith("note-")
      ) {
        return block;
      }
      processed += 1;
      return { ...block, content: `${block.content ?? ""}!` };
    },
  });
  const releaseBehavior = editor.blockRegistry.registerBehavior(new RejectParagraphMove(), 100);
  const topology = prepareSideBlockPage(editor);
  assert.deepEqual(processed, 2);
  assert.deepEqual(editor.blocks.getParentId(authored.id), topology.pageRootId);
  assert.deepEqual(editor.blocks.getBlockNode(topology.pageRootId)?.content, "!");
  assert.deepEqual(editor.blocks.getBlockNode(topology.storageRootId)?.content, "!");

  const sideBlock = createEditableSideBlock(editor, {
    columnId: "right",
    blockAnchorId: authored.id,
    type: "note",
    container: {
      id: "note-root",
      type: "paragraph",
      children: [{ id: "note-child", type: "paragraph" }],
    },
  });
  assert.deepEqual(processed, 4);
  assert.deepEqual(editor.blocks.getBlockNode(sideBlock.data.rootBlockId)?.content, "!");
  assert.deepEqual(editor.blocks.getBlockNode("note-child")?.content, "!");

  releaseBehavior();
  releaseProcessor();
  await editor.destroy();
  await document.destroy();
});

test("rejects editable creation before every write when page, anchor, or container is invalid", async () => {
  const { editor, document } = createSideBlockEditor();
  const authored = editor.blocks.insertBlock({ id: "authored", type: "paragraph" });
  const beforePreparation = editor.dump();
  assert.throws(
    () =>
      createEditableSideBlock(editor, {
        columnId: "right",
        blockAnchorId: authored.id,
        type: "note",
        container: { id: "note-root", type: "paragraph" },
      }),
    /Prepare/,
  );
  assert.deepEqual(editor.dump(), beforePreparation);
  const topology = prepareSideBlockPage(editor);
  const beforeFailures = editor.dump();
  assert.throws(
    () =>
      createEditableSideBlock(editor, {
        columnId: "right",
        blockAnchorId: topology.storageRootId,
        type: "note",
        container: { id: "note-root", type: "paragraph" },
      }),
    /anchor inside/,
  );
  assert.throws(
    () =>
      createEditableSideBlock(editor, {
        columnId: "right",
        blockAnchorId: authored.id,
        type: "note",
        container: { id: "note-root", type: "missing.type" },
      }),
    /not registered/,
  );
  assert.throws(
    () =>
      createEditableSideBlock(editor, {
        columnId: "right",
        blockAnchorId: authored.id,
        type: " ",
        container: { id: "invalid-type-note", type: "paragraph" },
      }),
    /Invalid editable side-block layout/,
  );
  assert.deepEqual(editor.blocks.getChildIds(topology.storageRootId), []);
  assert.deepEqual(editor.dump(), beforeFailures);
  await editor.destroy();
  await document.destroy();
});

test("creates exact note identities with one-step undo and ordinary nested editing", async () => {
  const { editor, document } = createSideBlockEditor();
  const authored = editor.blocks.insertBlock({ id: "authored", type: "paragraph" });
  const topology = prepareSideBlockPage(editor);
  editor.history.clear();
  const store = new DocumentSideNodeStore(document);

  const sideBlock = createEditableSideBlock(editor, {
    blockAnchorId: authored.id,
    type: "note",
    columnId: "left-notes",
    container: {
      id: "note-root",
      type: "paragraph",
      children: [{ id: "note-first", type: "paragraph", content: "First" }],
    },
  });

  assert.deepEqual(sideBlock.data.rootBlockId, "note-root");
  assert.deepEqual(editor.blocks.getChildIds(topology.storageRootId), ["note-root"]);
  assert.deepEqual(editor.blocks.getChildIds("note-root"), ["note-first"]);
  assert.deepEqual(store.getNode(sideBlock.id), sideBlock);
  assert.deepEqual(store.getColumn("left-notes").blocks.get(authored.id), [
    { id: sideBlock.id, type: "note" },
  ]);
  editor.history.undo();
  assert.deepEqual(editor.blocks.hasBlock("note-root"), false);
  assert.equal(store.getNode(sideBlock.id), undefined);
  editor.history.redo();
  assert.deepEqual(editor.blocks.getChildIds(topology.storageRootId), ["note-root"]);
  assert.deepEqual(store.getNode(sideBlock.id)?.data, {
    rootBlockId: "note-root",
  });

  editor.blocks.insertBlock(
    { id: "note-second", type: "paragraph", content: "Second" },
    { parentId: "note-root" },
  );
  editor.blocks.updateBlock("note-second", { content: "Edited" });
  assert.deepEqual(editor.blocks.getBlockNode("note-second")?.content, "Edited");
  const snapshot = editor.dump();
  editor.load(snapshot);
  assert.deepEqual(editor.dump(), snapshot);
  assert.deepEqual(getSideBlockPage(editor.getDocument()), topology);
  assert.deepEqual(editor.blocks.getChildIds("note-root"), ["note-first", "note-second"]);

  await editor.destroy();
  await document.destroy();
});

test("uses the supplied Page generator and leaves no orphan when the adapter rejects a duplicate ID", async () => {
  const { editor, document } = createSideBlockEditor();
  const anchor = editor.blocks.insertBlock({ type: "paragraph" });
  const topology = prepareSideBlockPage(editor);
  const store = new DocumentSideNodeStore(document);
  const layout = new SideLayoutController({ store, generateId: () => "chosen-id" });
  try {
    const input = {
      blockAnchorId: anchor.id,
      type: "note",
      columnId: "left-notes",
      container: { type: "paragraph" },
    } as const;
    layout.addColumn({ id: input.columnId });
    const note = createEditableSideBlock(editor, input, layout);
    assert.equal(note.id, "chosen-id");
    assert.throws(() => createEditableSideBlock(editor, input, layout), /duplicate/i);
    assert.deepEqual(editor.blocks.getChildIds(topology.storageRootId), [note.data.rootBlockId]);
    assert.deepEqual(store.getColumn(input.columnId).blocks.get(anchor.id), [
      { id: note.id, type: "note" },
    ]);
  } finally {
    layout.destroy();
    await editor.destroy();
    await document.destroy();
  }
});

test("custom columns remove owned subtrees in one undo step and preserve moved blocks", async () => {
  const { editor, document } = createSideBlockEditor();
  try {
    const anchor = editor.blocks.insertBlock({ type: "paragraph" });
    const { pageRootId } = prepareSideBlockPage(editor);
    const store = createSideBlockStore(editor, { review: "paragraph" });
    const note = createEditableSideBlock(editor, {
      type: "review",
      columnId: "custom-review",
      blockAnchorId: anchor.id,
      container: { type: "paragraph" },
    });
    const id = note.data.rootBlockId;
    editor.history.clear();
    assert.ok(store.remove(note.id));
    assert.equal(document.blocks.getBlockNode(id), undefined);
    editor.history.undo();
    assert.ok(document.blocks.getBlockNode(id));
    assert.deepEqual(store.getColumn("custom-review").blocks.get(anchor.id), [
      { id: note.id, type: "review" },
    ]);
    document.blocks.moveBlocks([{ id, targetId: pageRootId, position: "inside" }]);
    assert.ok(store.remove(note.id));
    assert.equal(document.blocks.getParentId(id), pageRootId);
  } finally {
    await editor.destroy();
    await document.destroy();
  }
});
