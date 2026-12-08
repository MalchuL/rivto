import { defaultWritingBlockExtension } from "../../built-ins/built-ins";
import { createTestCoreEditor, createTestReactEditor } from "../../../test-utils";
import { sideBlocksExtension } from "../side-blocks-extension";
import {
  createEditableSideBlock,
  getSideBlockPage,
  prepareSideBlockPage,
  SIDE_BLOCK_PAGE_TYPE,
  SIDE_BLOCK_STORAGE_TYPE,
} from "../side-block-page";
import { getEditorSide } from "../../editor-sides/store/editor-sides-store";
import type { BlockInput } from "@chulane/document-model";
import type { BlockStructuralBehavior, BlockStructuralMoveContext } from "@chulane/rivto";

const jestApi = (import.meta as ImportMeta & { jest: typeof jest }).jest;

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
 * Creates a React runtime with the public writing and side-block registrations.
 *
 * @returns Core editor and React panel sharing one locally owned test document.
 */
async function createSideBlockEditor() {
  const editor = await createTestCoreEditor({ registerWritingBlock: false });
  const panel = createTestReactEditor({
    editor,
    extensions: [defaultWritingBlockExtension(), sideBlocksExtension()],
  });
  return { editor, panel };
}

test("prepares one page and storage topology while preserving authored root order", async () => {
  const { editor, panel } = await createSideBlockEditor();
  const first = editor.blocks.insertBlock({ id: "authored-first", type: "paragraph" });
  const second = editor.blocks.insertBlock({ id: "authored-second", type: "paragraph" });

  const topology = prepareSideBlockPage(panel.editor);

  expect(prepareSideBlockPage(panel.editor)).toEqual(topology);
  expect(editor.blocks.getRootIds()).toEqual([topology.pageRootId, topology.storageRootId]);
  expect(editor.blocks.getChildIds(topology.pageRootId)).toEqual([first.id, second.id]);
  expect(editor.blocks.getBlockNode(topology.pageRootId)?.type).toBe(SIDE_BLOCK_PAGE_TYPE);
  expect(editor.blocks.getBlockNode(topology.storageRootId)?.type).toBe(SIDE_BLOCK_STORAGE_TYPE);
  expect(getSideBlockPage(editor.getDocument())).toEqual(topology);

  panel.editor.destroy();
  editor.destroy();
});

test("runs creation processors once and bypasses interactive move rejection during preparation", async () => {
  const { editor, panel } = await createSideBlockEditor();
  const authored = editor.blocks.insertBlock({ id: "authored", type: "paragraph" });
  let processed = 0;
  const releaseProcessor = panel.editor.blocks.registerProcessor({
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
  const releaseBehavior = panel.editor.blockBehaviors.register(new RejectParagraphMove(), 100);
  const topology = prepareSideBlockPage(panel.editor);
  expect(processed).toBe(2);
  expect(editor.blocks.getParentId(authored.id)).toBe(topology.pageRootId);
  expect(editor.blocks.getBlockNode(topology.pageRootId)?.content).toBe("!");
  expect(editor.blocks.getBlockNode(topology.storageRootId)?.content).toBe("!");

  const sideBlock = createEditableSideBlock(panel.editor, {
    anchorId: authored.id,
    type: "note",
    container: {
      id: "note-root",
      type: "paragraph",
      children: [{ id: "note-child", type: "paragraph" }],
    },
  });
  expect(processed).toBe(4);
  expect(editor.blocks.getBlockNode(sideBlock.data.rootBlockId)?.content).toBe("!");
  expect(editor.blocks.getBlockNode("note-child")?.content).toBe("!");

  releaseBehavior();
  releaseProcessor();
  panel.editor.destroy();
  editor.destroy();
});

test("rejects editable creation before every write when page, anchor, or container is invalid", async () => {
  const { editor, panel } = await createSideBlockEditor();
  const authored = editor.blocks.insertBlock({ id: "authored", type: "paragraph" });
  const beforePreparation = editor.dump();

  expect(() =>
    createEditableSideBlock(panel.editor, {
      anchorId: authored.id,
      type: "note",
      container: { id: "note-root", type: "paragraph" },
    }),
  ).toThrow(/Prepare/);
  expect(editor.dump()).toEqual(beforePreparation);

  const topology = prepareSideBlockPage(panel.editor);
  const beforeFailures = editor.dump();
  const batchUpdates = jestApi.spyOn(editor.history, "batchUpdates");
  expect(() =>
    createEditableSideBlock(panel.editor, {
      anchorId: topology.storageRootId,
      type: "note",
      container: { id: "note-root", type: "paragraph" },
    }),
  ).toThrow(/anchor inside/);
  expect(() =>
    createEditableSideBlock(panel.editor, {
      anchorId: authored.id,
      type: "note",
      container: { id: "note-root", type: "missing.type" },
    }),
  ).toThrow(/not registered/);
  batchUpdates.mockClear();
  expect(() =>
    createEditableSideBlock(panel.editor, {
      anchorId: authored.id,
      type: "note",
      width: 100,
      container: { id: "invalid-width-note", type: "paragraph" },
    }),
  ).toThrow(/Invalid editable side-block layout/);
  expect(editor.blocks.getChildIds(topology.storageRootId)).toEqual([]);
  expect(batchUpdates).not.toHaveBeenCalled();
  expect(editor.dump()).toEqual(beforeFailures);
  batchUpdates.mockRestore();

  panel.editor.destroy();
  editor.destroy();
});

test("creates exact note identities with one-step undo and ordinary nested editing", async () => {
  const { editor, panel } = await createSideBlockEditor();
  const authored = editor.blocks.insertBlock({ id: "authored", type: "paragraph" });
  const topology = prepareSideBlockPage(panel.editor);
  editor.history.clear();

  const sideBlock = createEditableSideBlock(panel.editor, {
    anchorId: authored.id,
    type: "note",
    placement: "left",
    spacing: "flow",
    container: {
      id: "note-root",
      type: "paragraph",
      children: [{ id: "note-first", type: "paragraph", content: "First" }],
    },
  });

  expect(sideBlock.data.rootBlockId).toBe("note-root");
  expect(editor.blocks.getChildIds(topology.storageRootId)).toEqual(["note-root"]);
  expect(editor.blocks.getChildIds("note-root")).toEqual(["note-first"]);
  expect(getEditorSide(editor.getDocument(), sideBlock.id)).toEqual(sideBlock);

  editor.history.undo();
  expect(editor.blocks.hasBlock("note-root")).toBe(false);
  expect(getEditorSide(editor.getDocument(), sideBlock.id)).toBeUndefined();
  editor.history.redo();
  expect(editor.blocks.getChildIds(topology.storageRootId)).toEqual(["note-root"]);
  expect(getEditorSide(editor.getDocument(), sideBlock.id)?.data).toEqual({
    rootBlockId: "note-root",
  });

  editor.blocks.insertBlock(
    { id: "note-second", type: "paragraph", content: "Second" },
    { parentId: "note-root" },
  );
  editor.blocks.updateBlock("note-second", { content: "Edited" });
  expect(editor.blocks.getBlockNode("note-second")?.content).toBe("Edited");

  const snapshot = editor.dump();
  editor.load(snapshot);
  expect(editor.dump()).toEqual(snapshot);
  expect(getSideBlockPage(editor.getDocument())).toEqual(topology);
  expect(editor.blocks.getChildIds("note-root")).toEqual(["note-first", "note-second"]);

  panel.editor.destroy();
  editor.destroy();
});

test("rolls back both structural registrations on a conflict and supports disposal and reinstall", async () => {
  const core = await createTestCoreEditor();
  const { editor } = createTestReactEditor({ editor: core });
  try {
    const releaseConflict = core.blockRegistry.defineBlock({ type: SIDE_BLOCK_STORAGE_TYPE });
    expect(() => editor.extensions.install(sideBlocksExtension())).toThrow(/registered/);
    expect(core.blockRegistry.has(SIDE_BLOCK_PAGE_TYPE)).toBe(false);
    expect(editor.renderers.has(SIDE_BLOCK_PAGE_TYPE)).toBe(false);
    expect(core.blockRegistry.has(SIDE_BLOCK_STORAGE_TYPE)).toBe(true);
    releaseConflict();
    for (let install = 0; install < 2; install++) {
      const dispose = editor.extensions.install(sideBlocksExtension());
      for (const type of [SIDE_BLOCK_PAGE_TYPE, SIDE_BLOCK_STORAGE_TYPE]) {
        expect(core.blockRegistry.has(type)).toBe(true);
        expect(editor.renderers.has(type)).toBe(true);
      }
      expect(editor.surfaces.getEditorWrappers("block")).toEqual([]);
      dispose();
      for (const type of [SIDE_BLOCK_PAGE_TYPE, SIDE_BLOCK_STORAGE_TYPE]) {
        expect(core.blockRegistry.has(type)).toBe(false);
        expect(editor.renderers.has(type)).toBe(false);
      }
    }
  } finally {
    await editor.destroy();
    await core.destroy();
  }
});
