import { createTestCoreEditor } from "../../../test-utils";
import { YjsDoc } from "@chulane/crdt-doc";
import { DocumentModelImpl } from "@chulane/document-model";
import { createStructuralSelection } from "@chulane/rivto";
import {
  createSideBlock,
  deleteSideBlock,
  getSideBlock,
  getSideBlocks,
  updateSideBlockData,
  updateSideBlockWidth,
} from "../side-blocks-store";

const jestApi = (import.meta as ImportMeta & { jest: typeof jest }).jest;

it("reads only the requested valid side-block record", async () => {
  const editor = await createTestCoreEditor();
  const document = editor.getDocument();
  const anchor = editor.blocks.insertBlock({ type: "paragraph" });
  const side = createSideBlock(document, {
    anchorId: anchor.id,
    type: "note",
    data: { text: "One" },
  });
  document.pluginData.set("unrelated", { large: "x".repeat(10_000) });
  const get = jestApi.spyOn(document.pluginData, "get");
  const getAll = jestApi.spyOn(document.pluginData, "getAll");
  expect(getSideBlock(document, side.id)).toEqual(side);
  expect(get).toHaveBeenCalledTimes(2);
  expect(getAll).not.toHaveBeenCalled();
  expect(getSideBlock(document, "missing")).toBeUndefined();
  document.pluginData.set(`rivto.side-blocks.${side.id}`, { ...side, id: "other" });
  expect(getSideBlock(document, side.id)).toBeUndefined();
  expect(getAll).not.toHaveBeenCalled();
  get.mockRestore();
  getAll.mockRestore();
  await editor.destroy();
});

it("lists valid side blocks with one plugin-data snapshot", async () => {
  const editor = await createTestCoreEditor();
  const document = editor.getDocument();
  const anchor = editor.blocks.insertBlock({ type: "paragraph" });
  const first = createSideBlock(document, {
    anchorId: anchor.id,
    type: "comment",
    data: { text: "One" },
  });
  const second = createSideBlock(document, {
    anchorId: anchor.id,
    type: "note",
    data: { text: "Two" },
    spacing: "flow",
  });
  document.pluginData.set("unrelated", { large: "x".repeat(10_000) });
  document.pluginData.set("rivto.side-blocks.malformed", { id: "different" });
  const getAll = jestApi.spyOn(document.pluginData, "getAll");
  expect(
    getSideBlocks(document)
      .map((block) => block.id)
      .sort(),
  ).toEqual([first.id, second.id].sort());
  expect(getAll).toHaveBeenCalledTimes(1);
  getAll.mockRestore();
  await editor.destroy();
});

it("updates and deletes side blocks through history without deleting them with anchors", async () => {
  const editor = await createTestCoreEditor();
  const document = editor.getDocument();
  const anchor = editor.blocks.insertBlock({ type: "paragraph", content: "Anchor" });
  const first = createSideBlock(document, {
    anchorId: anchor.id,
    type: "comment",
    data: { text: "One" },
  });
  updateSideBlockData(document, first.id, { text: "Changed" });
  expect(getSideBlock(document, first.id)?.data).toEqual({ text: "Changed" });
  document.history.undo();
  expect(getSideBlock(document, first.id)?.data).toEqual({ text: "One" });
  document.history.redo();
  expect(getSideBlock(document, first.id)?.data).toEqual({ text: "Changed" });
  editor.blocks.removeBlock(anchor.id);
  expect(getSideBlock(document, first.id)).toBeDefined();
  document.history.undo();
  expect(document.blocks.hasBlock(anchor.id)).toBe(true);
  expect(deleteSideBlock(document, first.id)).toBe(true);
  expect(getSideBlock(document, first.id)).toBeUndefined();
  document.history.undo();
  expect(getSideBlock(document, first.id)).toBeDefined();
  document.history.redo();
  expect(getSideBlock(document, first.id)).toBeUndefined();
  await editor.destroy();
});

it("validates widths and preserves the latest record through resize undo", async () => {
  const editor = await createTestCoreEditor();
  const document = editor.getDocument();
  const anchor = editor.blocks.insertBlock({ type: "paragraph" });
  expect(() =>
    createSideBlock(document, { anchorId: anchor.id, type: "note", data: "Side", width: 119 }),
  ).toThrow(/Invalid side-block layout/);
  const side = createSideBlock(document, {
    anchorId: anchor.id,
    type: "note",
    data: { text: "Initial" },
    width: 220,
  });
  document.history.clear();
  updateSideBlockData(document, side.id, { text: "Latest" });
  expect(updateSideBlockWidth(document, side.id, 310)).toBe(true);
  expect(getSideBlock(document, side.id)).toMatchObject({
    data: { text: "Latest" },
    width: 310,
  });
  document.history.undo();
  expect(getSideBlock(document, side.id)).toMatchObject({
    data: { text: "Latest" },
    width: 220,
  });
  expect(() => updateSideBlockWidth(document, side.id, Number.NaN)).toThrow(/CSS pixels/);
  expect(updateSideBlockWidth(document, "missing", 300)).toBe(false);
  await editor.destroy();
});

it("round trips side blocks through snapshots without including them in block clipboard data", async () => {
  const editor = await createTestCoreEditor();
  const document = editor.getDocument();
  const anchor = editor.blocks.insertBlock({ type: "paragraph", content: "Anchor" });
  const side = createSideBlock(document, {
    anchorId: anchor.id,
    type: "note",
    data: "Side",
    width: 320,
  });
  updateSideBlockWidth(document, side.id, 350);
  const snapshot = document.getSnapshot();
  expect(snapshot.pluginData?.[`rivto.side-blocks.${side.id}`]).toMatchObject({ id: side.id });
  const copied = editor.clipboard.copy(createStructuralSelection([anchor.id]));
  expect(copied?.blocks[0]?.content).toBe("Anchor");
  expect(JSON.stringify(copied)).not.toContain(side.id);
  const restored = new DocumentModelImpl(new YjsDoc("side-snapshot"));
  restored.loadSnapshot(snapshot);
  expect(getSideBlocks(restored)).toEqual(getSideBlocks(document));
  await editor.destroy();
  await restored.destroy();
});

it("merges independently created side blocks when peers start without side data", async () => {
  const leftCrdt = new YjsDoc("side-left");
  const rightCrdt = new YjsDoc("side-right");
  const left = new DocumentModelImpl(leftCrdt);
  const right = new DocumentModelImpl(rightCrdt);
  const editor = await createTestCoreEditor({ document: left });
  const anchor = editor.blocks.insertBlock({ type: "paragraph", content: "Shared" });
  rightCrdt.applySnapshot(leftCrdt.getSnapshot());
  const first = createSideBlock(left, { anchorId: anchor.id, type: "note", data: "Left" });
  const second = createSideBlock(right, { anchorId: anchor.id, type: "note", data: "Right" });
  const leftSnapshot = leftCrdt.getSnapshot();
  const rightSnapshot = rightCrdt.getSnapshot();
  leftCrdt.applySnapshot(rightSnapshot);
  rightCrdt.applySnapshot(leftSnapshot);
  expect(
    getSideBlocks(left)
      .map((block) => block.id)
      .sort(),
  ).toEqual([first.id, second.id].sort());
  expect(getSideBlocks(right)).toEqual(getSideBlocks(left));
  await editor.destroy();
  await right.destroy();
});

it.each([false, true])(
  "merges concurrent content and width after portable restore: %s",
  async (restore) => {
    const sourceCrdt = new YjsDoc("side-width-source");
    const source = new DocumentModelImpl(sourceCrdt);
    const leftCrdt = new YjsDoc("side-width-left");
    const left = new DocumentModelImpl(leftCrdt);
    const rightCrdt = new YjsDoc("side-width-right");
    const right = new DocumentModelImpl(rightCrdt);
    try {
      source.blocks.insertBlock({ id: "anchor", type: "paragraph" });
      const side = createSideBlock(source, {
        anchorId: "anchor",
        type: "note",
        data: "Before",
        width: 240,
      });
      if (restore) {
        left.loadSnapshot(source.getSnapshot());
      } else {
        leftCrdt.applySnapshot(sourceCrdt.getSnapshot());
      }
      rightCrdt.applySnapshot(leftCrdt.getSnapshot());
      updateSideBlockData(left, side.id, "After");
      updateSideBlockWidth(right, side.id, 320);

      leftCrdt.applySnapshot(rightCrdt.getSnapshot());
      rightCrdt.applySnapshot(leftCrdt.getSnapshot());
      const merged = { ...side, data: "After", width: 320 };
      expect(getSideBlock(left, side.id)).toEqual(merged);
      expect(getSideBlocks(right)).toEqual([merged]);
    } finally {
      await Promise.all([source.destroy(), left.destroy(), right.destroy()]);
    }
  },
);
