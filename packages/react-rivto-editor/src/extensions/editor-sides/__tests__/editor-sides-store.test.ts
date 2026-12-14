import { createTestCoreEditor } from "../../../test-utils";
import { YjsDoc } from "@chulane/crdt-doc";
import { DocumentModelImpl } from "@chulane/document-model";
import { createStructuralSelection } from "@chulane/rivto";
import {
  createEditorSide,
  deleteEditorSide,
  getEditorSide,
  getEditorSides,
  updateEditorSideData,
  updateEditorSideWidth,
} from "../editor-sides-store";

const jestApi = (import.meta as ImportMeta & { jest: typeof jest }).jest;

it("reads only the requested valid editor side record", async () => {
  const editor = await createTestCoreEditor();
  const document = editor.getDocument();
  const anchor = editor.blocks.insertBlock({ type: "paragraph" });
  const side = createEditorSide(document, {
    blockAnchorId: anchor.id,
    type: "note",
    data: { text: "One" },
  });
  expect(side.blockAnchorId).toBe(anchor.id);
  expect(side).not.toHaveProperty("anchorId");
  expect(side).not.toHaveProperty("anchorType");
  document.pluginData.set("unrelated", { large: "x".repeat(10_000) });
  const get = jestApi.spyOn(document.pluginData, "get");
  const getAll = jestApi.spyOn(document.pluginData, "getAll");
  expect(getEditorSide(document, side.id)).toEqual(side);
  expect(get).toHaveBeenCalledTimes(2);
  expect(getAll).not.toHaveBeenCalled();
  expect(getEditorSide(document, "missing")).toBeUndefined();
  document.pluginData.set(`rivto.side-blocks.${side.id}`, { ...side, id: "other" });
  expect(getEditorSide(document, side.id)).toBeUndefined();
  expect(getAll).not.toHaveBeenCalled();
  get.mockRestore();
  getAll.mockRestore();
  await editor.destroy();
});

it("lists valid editor sides with one plugin-data snapshot", async () => {
  const editor = await createTestCoreEditor();
  const document = editor.getDocument();
  const anchor = editor.blocks.insertBlock({ type: "paragraph" });
  const first = createEditorSide(document, {
    blockAnchorId: anchor.id,
    type: "comment",
    data: { text: "One" },
  });
  const second = createEditorSide(document, {
    blockAnchorId: anchor.id,
    type: "note",
    data: { text: "Two" },
    spacing: "flow",
  });
  document.pluginData.set("unrelated", { large: "x".repeat(10_000) });
  document.pluginData.set("rivto.side-blocks.malformed", { id: "different" });
  const getAll = jestApi.spyOn(document.pluginData, "getAll");
  expect(
    getEditorSides(document)
      .map((side) => side.id)
      .sort(),
  ).toEqual([first.id, second.id].sort());
  expect(getAll).toHaveBeenCalledTimes(1);
  getAll.mockRestore();
  await editor.destroy();
});

it("updates and deletes editor sides through history without deleting them with anchors", async () => {
  const editor = await createTestCoreEditor();
  const document = editor.getDocument();
  const anchor = editor.blocks.insertBlock({ type: "paragraph", content: "Anchor" });
  const first = createEditorSide(document, {
    blockAnchorId: anchor.id,
    type: "comment",
    data: { text: "One" },
  });
  updateEditorSideData(document, first.id, { text: "Changed" });
  expect(getEditorSide(document, first.id)?.data).toEqual({ text: "Changed" });
  document.history.undo();
  expect(getEditorSide(document, first.id)?.data).toEqual({ text: "One" });
  document.history.redo();
  expect(getEditorSide(document, first.id)?.data).toEqual({ text: "Changed" });
  editor.blocks.removeBlock(anchor.id);
  expect(getEditorSide(document, first.id)).toBeDefined();
  document.history.undo();
  expect(document.blocks.hasBlock(anchor.id)).toBe(true);
  expect(deleteEditorSide(document, first.id)).toBe(true);
  expect(getEditorSide(document, first.id)).toBeUndefined();
  document.history.undo();
  expect(getEditorSide(document, first.id)).toBeDefined();
  document.history.redo();
  expect(getEditorSide(document, first.id)).toBeUndefined();
  await editor.destroy();
});

it("validates widths and preserves the latest record through resize undo", async () => {
  const editor = await createTestCoreEditor();
  const document = editor.getDocument();
  const anchor = editor.blocks.insertBlock({ type: "paragraph" });
  expect(() =>
    createEditorSide(document, {
      blockAnchorId: anchor.id,
      type: "note",
      data: "Side",
      width: 119,
    }),
  ).toThrow(/Invalid editor-side layout/);
  const side = createEditorSide(document, {
    blockAnchorId: anchor.id,
    type: "note",
    data: { text: "Initial" },
    width: 220,
  });
  document.history.clear();
  updateEditorSideData(document, side.id, { text: "Latest" });
  expect(updateEditorSideWidth(document, side.id, 310)).toBe(true);
  expect(getEditorSide(document, side.id)).toMatchObject({
    data: { text: "Latest" },
    width: 310,
  });
  document.history.undo();
  expect(getEditorSide(document, side.id)).toMatchObject({
    data: { text: "Latest" },
    width: 220,
  });
  expect(() => updateEditorSideWidth(document, side.id, Number.NaN)).toThrow(/CSS pixels/);
  expect(updateEditorSideWidth(document, "missing", 300)).toBe(false);
  await editor.destroy();
});

it("round trips editor sides through snapshots without including them in block clipboard data", async () => {
  const editor = await createTestCoreEditor();
  const document = editor.getDocument();
  const anchor = editor.blocks.insertBlock({ type: "paragraph", content: "Anchor" });
  const side = createEditorSide(document, {
    blockAnchorId: anchor.id,
    type: "note",
    data: "Side",
    width: 320,
  });
  updateEditorSideWidth(document, side.id, 350);
  const snapshot = document.getSnapshot();
  expect(snapshot.pluginData?.[`rivto.side-blocks.${side.id}`]).toMatchObject({ id: side.id });
  const copied = editor.clipboard.copy(createStructuralSelection([anchor.id]));
  expect(copied?.blocks[0]?.content).toBe("Anchor");
  expect(JSON.stringify(copied)).not.toContain(side.id);
  const restored = new DocumentModelImpl(new YjsDoc("side-snapshot"));
  restored.loadSnapshot(snapshot);
  expect(getEditorSides(restored)).toEqual(getEditorSides(document));
  await editor.destroy();
  await restored.destroy();
});

it("merges independently created editor sides when peers start without side data", async () => {
  const leftCrdt = new YjsDoc("side-left");
  const rightCrdt = new YjsDoc("side-right");
  const left = new DocumentModelImpl(leftCrdt);
  const right = new DocumentModelImpl(rightCrdt);
  const editor = await createTestCoreEditor({ document: left });
  const anchor = editor.blocks.insertBlock({ type: "paragraph", content: "Shared" });
  rightCrdt.applySnapshot(leftCrdt.getSnapshot());
  const first = createEditorSide(left, { blockAnchorId: anchor.id, type: "note", data: "Left" });
  const second = createEditorSide(right, { blockAnchorId: anchor.id, type: "note", data: "Right" });
  const leftSnapshot = leftCrdt.getSnapshot();
  const rightSnapshot = rightCrdt.getSnapshot();
  leftCrdt.applySnapshot(rightSnapshot);
  rightCrdt.applySnapshot(leftSnapshot);
  expect(
    getEditorSides(left)
      .map((side) => side.id)
      .sort(),
  ).toEqual([first.id, second.id].sort());
  expect(getEditorSides(right)).toEqual(getEditorSides(left));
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
      const side = createEditorSide(source, {
        blockAnchorId: "anchor",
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
      updateEditorSideData(left, side.id, "After");
      updateEditorSideWidth(right, side.id, 320);

      leftCrdt.applySnapshot(rightCrdt.getSnapshot());
      rightCrdt.applySnapshot(leftCrdt.getSnapshot());
      const merged = { ...side, data: "After", width: 320 };
      expect(getEditorSide(left, side.id)).toEqual(merged);
      expect(getEditorSides(right)).toEqual([merged]);
    } finally {
      await Promise.all([source.destroy(), left.destroy(), right.destroy()]);
    }
  },
);

it("loads Page side records and keeps width overrides separate from content edits", async () => {
  const document = new DocumentModelImpl(new YjsDoc("external-side-snapshot"));
  const record = {
    id: "discussion",
    blockAnchorId: "paragraph",
    type: "discussion",
    width: 220,
    spacing: "flow",
    placement: "left",
    createdAt: 123,
    data: { message: "Initial" },
  };
  const key = "rivto.side-blocks.discussion";
  const widthKey = "rivto.side-block-widths.discussion";
  try {
    document.loadSnapshot({
      ...document.getSnapshot(),
      pluginData: { [key]: record, [widthKey]: 300 },
    });
    expect(getEditorSides(document)).toEqual([{ ...record, width: 300 }]);
    expect(updateEditorSideWidth(document, record.id, 380)).toBe(true);
    expect(document.pluginData.get(key)).toEqual(record);
    expect(updateEditorSideData(document, record.id, { message: "Edited" })).toBe(true);
    expect(document.pluginData.get(key)).toEqual({ ...record, data: { message: "Edited" } });
    expect(document.pluginData.get(widthKey)).toBe(380);
    document.history.undo();
    expect(getEditorSide(document, record.id)).toEqual({ ...record, width: 380 });
    document.history.undo();
    expect(getEditorSide(document, record.id)).toEqual({ ...record, width: 300 });
  } finally {
    await document.destroy();
  }
});

it("reads legacy block anchors and leaves legacy element records in plugin data", async () => {
  const document = new DocumentModelImpl(new YjsDoc("legacy-side-snapshot"));
  const record = {
    id: "legacy-block",
    type: "comment",
    spacing: "reserve",
    placement: "right",
    createdAt: 123,
    data: "Initial",
  };
  const block = { ...record, anchorId: "shared", anchorType: "block" };
  const element = { ...block, id: "legacy-element", anchorType: "element" };
  const blockKey = "rivto.side-blocks.legacy-block";
  const elementKey = "rivto.side-blocks.legacy-element";
  try {
    document.loadSnapshot({
      ...document.getSnapshot(),
      pluginData: { [blockKey]: block, [elementKey]: element },
    });
    expect(getEditorSides(document)).toEqual([{ ...record, blockAnchorId: "shared" }]);
    expect(updateEditorSideData(document, block.id, "Edited")).toBe(true);
    expect(document.pluginData.get(blockKey)).toEqual({
      ...record,
      blockAnchorId: "shared",
      data: "Edited",
    });
    expect(getEditorSide(document, element.id)).toBeUndefined();
    expect(document.pluginData.get(elementKey)).toEqual(element);
  } finally {
    await document.destroy();
  }
});
