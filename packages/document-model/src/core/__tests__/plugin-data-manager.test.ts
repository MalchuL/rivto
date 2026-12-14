import { YjsDoc } from "@chulane/crdt-doc";
import { DocumentModelImpl } from "../document-model";

/**
 * Applies pending changes from both documents through their public CRDT adapters.
 *
 * @param left - First peer with local changes.
 * @param right - Second peer edited independently.
 * @returns Both clients have received the other peer's captured state.
 */
function sync(left: YjsDoc, right: YjsDoc): void {
  const update = left.getSnapshot();
  left.applySnapshot(right.getSnapshot());
  right.applySnapshot(update);
}

describe("DocumentPluginDataManager", () => {
  test("keeps CRDT runtime state outside the public model", () => {
    const document = new DocumentModelImpl(new YjsDoc("private-runtime"));

    const exposesCrdt: "crdt" extends keyof typeof document ? true : false = false;
    const exposesOrigin: "origin" extends keyof typeof document ? true : false = false;
    const exposesUndoScopes: "undoScopes" extends keyof typeof document ? true : false = false;
    const blocksExposeUndoScopes: "undoScopes" extends keyof typeof document.blocks ? true : false =
      false;
    const elementsExposeUndoScopes: "undoScopes" extends keyof typeof document.elements
      ? true
      : false = false;
    const pluginsExposeUndoScopes: "undoScopes" extends keyof typeof document.pluginData
      ? true
      : false = false;
    const blocksExposePipe: "pipe" extends keyof typeof document.blocks ? true : false = false;
    const elementsExposePipe: "pipe" extends keyof typeof document.elements ? true : false = false;
    const exposesUndoFactory: "createUndoManager" extends keyof typeof document ? true : false =
      false;
    const exposesTransaction: "transact" extends keyof typeof document ? true : false = false;
    const exposesPluginMap: "getMap" extends keyof typeof document.pluginData ? true : false =
      false;
    type RemovedBatching = Extract<
      "batchUpdates" | "batchUpdatesWithoutHistory",
      keyof typeof document
    >;
    const exposesBatching: Record<RemovedBatching, never> = {};
    expect(exposesCrdt).toBe(false);
    expect(exposesOrigin).toBe(false);
    expect(exposesUndoScopes).toBe(false);
    expect(blocksExposeUndoScopes).toBe(false);
    expect(elementsExposeUndoScopes).toBe(false);
    expect(pluginsExposeUndoScopes).toBe(false);
    expect(blocksExposePipe).toBe(false);
    expect(elementsExposePipe).toBe(false);
    expect(exposesUndoFactory).toBe(false);
    expect(exposesTransaction).toBe(false);
    expect(exposesPluginMap).toBe(false);
    expect(exposesBatching).toEqual({});
    expect(document).not.toHaveProperty("batchUpdates");
    expect(document).not.toHaveProperty("batchUpdatesWithoutHistory");
    expect(document.blocks).not.toHaveProperty("pipe");
    expect(document.elements).not.toHaveProperty("pipe");
    expect(document.history.batchUpdates).toBeInstanceOf(Function);
    expect(document.history.batchUpdatesWithoutHistory).toBeInstanceOf(Function);
    expect(document.history).toBeDefined();
  });

  test("updates one namespace without replacing neighbors and snapshots shared maps", () => {
    const document = new DocumentModelImpl(new YjsDoc("plugin-data"));
    document.pluginData.set("neighbor", { retained: true });
    document.pluginData.setField("visual", "one", { x: 1 });

    expect(document.pluginData.get("neighbor")).toEqual({ retained: true });
    expect(document.getSnapshot().pluginData).toEqual({
      neighbor: { retained: true },
      visual: { one: { x: 1 } },
    });

    document.loadSnapshot({
      version: 9,
      pluginData: {
        neighbor: { retained: false },
        visual: { two: { x: 2 } },
      },
    });
    expect(document.pluginData.get("visual")).toEqual({ two: { x: 2 } });
    expect(document.pluginData.get("neighbor")).toEqual({ retained: false });
  });

  test("participates in document undo history", async () => {
    const crdt = new YjsDoc("plugin-data-undo");
    const document = new DocumentModelImpl(crdt);
    const history = document.history;
    history.batchUpdates(() => document.pluginData.set("test", { value: 1 }));
    history.stopCapturing();
    expect(document.pluginData.get("test")).toEqual({ value: 1 });
    history.undo();
    expect(document.pluginData.get("test")).toBeUndefined();
    await document.destroy();
  });

  test("converges independent records inside a shared plugin namespace", () => {
    const docA = new YjsDoc("plugin-convergence-a");
    const docB = new YjsDoc("plugin-convergence-b");
    const modelA = new DocumentModelImpl(docA);
    const modelB = new DocumentModelImpl(docB);
    modelA.pluginData.setField("visual", "a", { x: 1 });
    sync(docA, docB);
    modelA.pluginData.setField("visual", "left", { x: 2 });
    modelB.pluginData.setField("visual", "right", { x: 3 });
    sync(docA, docB);
    expect(modelA.pluginData.get("visual")).toEqual(modelB.pluginData.get("visual"));
    expect(modelA.pluginData.get("visual")).toMatchObject({ left: { x: 2 }, right: { x: 3 } });
  });

  test("reads and deletes detached namespace fields", () => {
    const document = new DocumentModelImpl(new YjsDoc("plugin-fields"));
    document.pluginData.set("visual", { one: { x: 1 }, two: true });

    const one = document.pluginData.getField<{ x: number }>("visual", "one")!;
    one.x = 2;
    expect(document.pluginData.getField("visual", "one")).toEqual({ x: 1 });
    expect(document.pluginData.deleteField("visual", "two")).toBe(true);
    expect(document.pluginData.deleteField("visual", "missing")).toBe(false);
    expect(document.pluginData.get("visual")).toEqual({ one: { x: 1 } });
  });
});

test("emits changed namespace IDs and deep paths once per plugin transaction", async () => {
  const document = new DocumentModelImpl(new YjsDoc("path-edits"));
  const { pluginData, history } = document;
  const namespaces = jest.fn();
  const subscription = jest.fn();
  const stop = pluginData.subscribeChanges(namespaces);
  const stopVisual = pluginData.subscribe("visual", subscription);
  pluginData.set("visual", { nodes: { a: { data: { color: "green" } } }, order: [] });
  expect(subscription).toHaveBeenLastCalledWith({ pluginId: "visual", paths: [[]] });
  document.blocks.insertBlock({ type: "paragraph" });
  expect(namespaces).toHaveBeenCalledTimes(1);
  history.batchUpdates(() => {
    pluginData.setField("visual", ["nodes", "a", "data", "color"], "red");
    pluginData.setField("visual", ["nodes", "a", "width"], 120);
    pluginData.splice("visual", "order", 0, 0, "a");
    pluginData.set("other", 42);
  });
  expect(namespaces).toHaveBeenCalledTimes(2);
  expect(new Set(namespaces.mock.calls[1]![0])).toEqual(new Set(["visual", "other"]));
  expect(subscription).toHaveBeenCalledTimes(2);
  expect(subscription).toHaveBeenLastCalledWith({
    pluginId: "visual",
    paths: expect.arrayContaining([
      ["nodes", "a", "data", "color"],
      ["nodes", "a", "width"],
      ["order"],
    ]),
  });
  history.undo();
  expect(subscription).toHaveBeenCalledTimes(3);
  history.redo();
  expect(subscription).toHaveBeenCalledTimes(4);
  expect(pluginData.getField("visual", "order")).toEqual(["a"]);
  stop();
  stopVisual();
  pluginData.delete("visual");
  expect(namespaces).toHaveBeenCalledTimes(4);
  expect(subscription).toHaveBeenCalledTimes(4);
  await document.destroy();
});

test("restores shared nested lists and maps and rejects unsafe edits before any mutation", async () => {
  const document = new DocumentModelImpl(new YjsDoc("nested-fields"));
  const { pluginData } = document;
  const before = {
    scalar: 42,
    list: [1, 2, { value: "test" }],
    nested: { a: { entries: [{ b: 1 }] } },
  };
  document.loadSnapshot({ version: 9, pluginData: before });
  const detached = pluginData.getField<{ b: number }[]>("nested", ["a", "entries"])!;
  detached[0]!.b = 100;
  expect(() => pluginData.splice("nested", ["a", "entries"], 0, 1, NaN)).toThrow(TypeError);
  expect(() => pluginData.splice("nested", ["a", "entries"], 0, 2, "bad")).toThrow(RangeError);
  expect(() => pluginData.setField("nested", ["missing", "a"], "bad")).toThrow();
  expect(() => pluginData.setField("nested", ["a", "__proto__"], {})).toThrow(TypeError);
  expect(() => pluginData.setField("nested", [], {})).toThrow(TypeError);
  expect(() => pluginData.set("constructor", false)).toThrow();
  expect(pluginData.getField("list", "yjsObj")).toBeUndefined();
  expect(pluginData.getAll()).toEqual(before);
  pluginData.splice("nested", ["a", "entries"], 1, 0, "new");
  expect(pluginData.getField("nested", ["a", "entries"])).toEqual([{ b: 1 }, "new"]);
  expect(pluginData.deleteField("nested", ["a", "entries"])).toBe(true);
  expect(pluginData.deleteField("nested", ["a", "entries"])).toBe(false);
  expect(pluginData.get("nested")).toEqual({ a: {} });
  await document.destroy();
});

test("a peer receives addressed updates after a portable restore and preceding deletes win", async () => {
  const a = new YjsDoc("shared-a");
  const b = new YjsDoc("shared-b");
  const left = new DocumentModelImpl(a);
  const right = new DocumentModelImpl(b);
  left.loadSnapshot({
    version: 9,
    pluginData: { shared: { order: [], items: { x: { count: 1 } } } },
  });
  sync(a, b);
  const listener = jest.fn();
  right.pluginData.subscribe("shared", listener);
  left.pluginData.splice("shared", "order", 0, 0, "a");
  right.pluginData.splice("shared", "order", 0, 0, "b");
  left.pluginData.deleteField("shared", ["items", "x"]);
  right.pluginData.setField("shared", ["items", "x", "count"], 2);
  sync(a, b);
  expect(listener).toHaveBeenLastCalledWith({
    pluginId: "shared",
    paths: expect.arrayContaining([["order"], ["items", "x"]]),
  });
  expect(right.pluginData.get("shared")).toEqual(left.pluginData.get("shared"));
  expect(right.pluginData.getField("shared", ["items", "x"])).toBeUndefined();
  expect(right.pluginData.getField<string[]>("shared", "order")!.sort()).toEqual(["a", "b"]);
  await Promise.all([left.destroy(), right.destroy()]);
});

test("releases both subscriptions when storage outlives the model", async () => {
  const storage = new YjsDoc("long-lived-storage");
  const document = new DocumentModelImpl(storage);
  const namespace = jest.fn();
  const field = jest.fn();
  document.pluginData.subscribeChanges(namespace);
  document.pluginData.subscribe("shared", field);
  const release = jest.spyOn(storage, "destroy").mockResolvedValueOnce(undefined);
  await document.destroy();
  release.mockRestore();
  const next = new DocumentModelImpl(storage);
  try {
    next.pluginData.set("shared", { value: 1 });
    expect(namespace).not.toHaveBeenCalled();
    expect(field).not.toHaveBeenCalled();
  } finally {
    await next.destroy();
  }
});
