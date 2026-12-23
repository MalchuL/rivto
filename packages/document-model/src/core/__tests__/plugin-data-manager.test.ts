import { YjsDoc } from "@chulane/crdt-doc";
import type { PluginData } from "../types";
import { DocumentModelImpl } from "../document-model";
import * as Y from "yjs";

const sync = (left: YjsDoc, right: YjsDoc): void => {
  const leftUpdate = Y.encodeStateAsUpdate(left.doc);
  const rightUpdate = Y.encodeStateAsUpdate(right.doc);
  Y.applyUpdate(left.doc, rightUpdate);
  Y.applyUpdate(right.doc, leftUpdate);
};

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
    type AdapterMethods = Extract<
      "observe" | "getPluginData" | "getAll" | "load" | "destroy",
      keyof PluginData
    >;
    const exposedAdapterMethods: Record<AdapterMethods, never> = {};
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
    expect(exposedAdapterMethods).toEqual({});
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
    document.pluginData.getPluginData("neighbor").set([], { retained: true });
    document.pluginData.getPluginData("visual").set(["one"], { x: 1 });

    expect(document.pluginData.getPluginData("neighbor").get()).toEqual({ retained: true });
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
    expect(document.pluginData.getPluginData("visual").get()).toEqual({ two: { x: 2 } });
    expect(document.pluginData.getPluginData("neighbor").get()).toEqual({ retained: false });
  });

  test("participates in document undo history", async () => {
    const crdt = new YjsDoc("plugin-data-undo");
    const document = new DocumentModelImpl(crdt);
    const history = document.history;
    history.batchUpdates(() => document.pluginData.getPluginData("test").set([], { value: 1 }));
    history.stopCapturing();
    expect(document.pluginData.getPluginData("test").get()).toEqual({ value: 1 });
    history.undo();
    expect(document.pluginData.getPluginData("test").get()).toBeUndefined();
    await document.destroy();
  });

  test("converges independent records inside a shared plugin namespace", () => {
    const docA = new YjsDoc("plugin-convergence-a");
    const docB = new YjsDoc("plugin-convergence-b");
    const modelA = new DocumentModelImpl(docA);
    const modelB = new DocumentModelImpl(docB);
    const visualA = modelA.pluginData.getPluginData("visual");
    const visualB = modelB.pluginData.getPluginData("visual");
    visualA.set(["a"], { x: 1 });
    sync(docA, docB);
    visualA.set(["left"], { x: 2 });
    visualB.set(["right"], { x: 3 });
    sync(docA, docB);
    expect(visualA.get()).toEqual(visualB.get());
    expect(visualA.get()).toMatchObject({ left: { x: 2 }, right: { x: 3 } });
  });

  test("reads and deletes detached namespace fields", () => {
    const document = new DocumentModelImpl(new YjsDoc("plugin-fields"));
    const visual = document.pluginData.getPluginData("visual");
    visual.set([], { one: { x: 1 }, two: true });

    const one = visual.get<{ x: number }>(["one"])!;
    one.x = 2;
    expect(visual.get(["one"])).toEqual({ x: 1 });
    expect(visual.delete(["two"])).toBe(true);
    expect(visual.delete(["missing"])).toBe(false);
    expect(visual.get()).toEqual({ one: { x: 1 } });
  });
});

test("merges edits to sibling fields after a snapshot restore", async () => {
  const left = new YjsDoc("nested-left");
  const right = new YjsDoc("nested-right");
  const a = new DocumentModelImpl(left);
  const b = new DocumentModelImpl(right);
  a.loadSnapshot({ version: 9, pluginData: { visual: { nodes: { one: { x: 1, y: 2 } } } } });
  sync(left, right);
  a.pluginData.getPluginData("visual").set(["nodes", "one", "x"], 3);
  b.pluginData.getPluginData("visual").set(["nodes", "one", "y"], 4);
  sync(left, right);
  const expected = { visual: { nodes: { one: { x: 3, y: 4 } } } };
  expect(a.getSnapshot().pluginData).toEqual(expected);
  expect(b.getSnapshot().pluginData).toEqual(expected);

  // Replacing a surviving map during reload would disconnect the peer's edit.
  a.loadSnapshot({ version: 9, pluginData: { visual: { nodes: { one: { x: 5, y: 4 } } } } });
  b.pluginData.getPluginData("visual").set(["nodes", "one", "z"], 6);
  sync(left, right);
  expect(a.pluginData.getPluginData("visual").get(["nodes", "one"])).toEqual({ x: 5, y: 4, z: 6 });
  expect(b.getSnapshot().pluginData).toEqual(a.getSnapshot().pluginData);
  await a.destroy();
  await b.destroy();
});

test("detaches nested values and undoes and redoes a nested deletion", async () => {
  const model = new DocumentModelImpl(new YjsDoc("nested-history"));
  const { pluginData, history } = model;
  pluginData.getPluginData("visual").set([], { nodes: {} });
  const tags = ["a"];
  const visual = pluginData.getPluginData("visual");
  visual.set(["nodes", "one"], { tags, active: true });
  tags.push("b");
  const path = ["nodes", "one", "tags"];
  visual.get<string[]>(path)!.push("c");
  expect(visual.get(path)).toEqual(["a"]);
  history.clear();
  history.batchUpdates(() => visual.delete(path));
  expect(visual.delete(path)).toBe(false);
  expect(pluginData.getPluginData("visual").get(["nodes", "one"])).toEqual({ active: true });
  history.undo();
  expect(visual.get(path)).toEqual(["a"]);
  history.redo();
  expect(visual.get(path)).toBeUndefined();
  await model.destroy();
});

test("validates map keys, array ranges and complete inserts before creating storage", async () => {
  const model = new DocumentModelImpl(new YjsDoc("nested-validation"));
  const { pluginData } = model;
  const visual = pluginData.getPluginData("visual");
  const items = ["items"];
  const notify = jest.fn();
  const off = visual.subscribe(notify);
  expect(visual.get()).toBeUndefined();
  expect(visual.get(items)).toBeUndefined();
  expect(visual.delete(["unknown"])).toBe(false);
  visual.splice(items, 0, 0);
  expect(() => pluginData.getPluginData(" __proto__ ")).toThrow();
  expect(() => visual.set(["count"], NaN)).toThrow();
  for (const key of ["__proto__", "constructor", "prototype"]) {
    expect(() => visual.get(["missing", key])).toThrow();
    expect(() => visual.set([key], 1)).toThrow();
    expect(() => visual.delete([key])).toThrow();
    expect(() => visual.subscribe([key], notify)).toThrow();
  }
  for (const index of [-1, 0.1, NaN, Infinity]) {
    expect(() => visual.get(["items", index])).toThrow();
    expect(() => visual.splice(items, index, 0, 1)).toThrow();
    expect(() => visual.splice(items, 0, index)).toThrow();
  }
  expect(() => visual.splice(items, 1, 0, "x")).toThrow();
  expect(() => visual.splice(items, 0, 0, 1, { x: NaN })).toThrow();
  expect(() => visual.splice(items, 0, 1)).toThrow();
  expect(() => visual.set(["items", 0, "x"], 1)).toThrow();
  expect(pluginData.getAll()).toEqual({});
  expect(notify).not.toHaveBeenCalled();
  visual.set(items, null);
  expect(visual.get(items)).toBeNull();
  expect(() => visual.splice(items, 0, 0, 1)).toThrow();
  expect(() => visual.set(["items", "wrong"], true)).toThrow();
  expect(visual.get()).toEqual({ items: null });
  off();
  await model.destroy();
});

test("observes only the addressed subtree across batching, replacement and history", async () => {
  const model = new DocumentModelImpl(new YjsDoc("subscriptions"));
  const { pluginData, history } = model;
  const visual = pluginData.getPluginData("visual");
  const node = ["nodes", "one"];
  const listener = jest.fn(() => visual.get(node));
  const path = [...node];
  const off = visual.subscribe(path, listener);
  path[1] = "two";
  visual.set([...node, "x"], 1);
  expect(listener).toHaveReturnedWith({ x: 1 });
  visual.set(["nodes", "two", "x"], 2);
  pluginData.getPluginData("other").splice([], 0, 0, 2);
  expect(listener).toHaveBeenCalledTimes(1);
  history.batchUpdates(() => {
    visual.set([...node, "x"], 3);
    visual.splice([...node, "items"], 0, 0, 1, 2);
  });
  expect(listener).toHaveBeenCalledTimes(2);
  history.clear();
  history.batchUpdates(() => visual.delete(["nodes"]));
  expect(listener).toHaveLastReturnedWith(undefined);
  history.undo();
  expect(listener).toHaveLastReturnedWith({ x: 3, items: [1, 2] });
  history.redo();
  expect(listener).toHaveLastReturnedWith(undefined);
  pluginData.getPluginData("visual").set([], { nodes: { one: { x: 4 } } });
  expect(listener).toHaveLastReturnedWith({ x: 4 });
  expect(listener).toHaveBeenCalledTimes(6);
  off();
  off();
  pluginData.getPluginData("visual").delete();
  visual.set([...node, "x"], 5);
  expect(pluginData.getPluginData("visual").get()).toEqual({ nodes: { one: { x: 5 } } });
  expect(listener).toHaveBeenCalledTimes(6);
  await model.destroy();
});

test("array positions follow inserts and deletions, with detached nested snapshots", async () => {
  const model = new DocumentModelImpl(new YjsDoc("array-positions"));
  const rows = model.pluginData.getPluginData("rows");
  const items = [0, "items"];
  const listener = jest.fn(() => rows.get(items));
  rows.subscribe(items, listener);
  rows.splice([], 0, 0, { items: [[1]] }, { items: [] });
  rows.splice([1, "items"], 0, 0, true);
  expect(listener).toHaveBeenCalledTimes(1);
  rows.splice([...items, 0], 1, 0, 2);
  expect(listener).toHaveLastReturnedWith([[1, 2]]);
  rows.splice([], 0, 0, { items: ["new"] });
  expect(listener).toHaveLastReturnedWith(["new"]);
  expect(rows.get()).toHaveLength(3);
  rows.splice([], 0, 1);
  expect(listener).toHaveLastReturnedWith([[1, 2]]);
  rows.get<{ items: number[][] }>([0])!.items[0]!.push(3);
  expect(rows.get()).toEqual([{ items: [[1, 2]] }, { items: [true] }]);
  expect(model.getSnapshot().pluginData).toEqual({ rows: rows.get() });
  expect(() => rows.set([0], {})).toThrow();
  expect(() => rows.delete([0])).toThrow();
  expect(() => rows.splice([], 1, 2)).toThrow();
  expect(rows.get()).toHaveLength(2);
  await model.destroy();
});

test("converges concurrent inserts in a shared list and notifies remote observers", async () => {
  const left = new YjsDoc("list-left");
  const right = new YjsDoc("list-right");
  const a = new DocumentModelImpl(left);
  const b = new DocumentModelImpl(right);
  a.loadSnapshot({ version: 9, pluginData: { visual: { order: [] } } });
  sync(left, right);
  const first = a.pluginData.getPluginData("visual");
  const second = b.pluginData.getPluginData("visual");
  first.splice(["order"], 0, 0, "a");
  second.splice(["order"], 0, 0, "b");
  const notify = jest.fn();
  second.subscribe(["order"], notify);
  const changes = jest.fn();
  second.subscribe(changes);
  sync(left, right);
  expect(notify).toHaveBeenCalledTimes(1);
  expect(changes).toHaveBeenCalledWith([["order"]]);
  expect(first.get<string[]>(["order"])).toEqual(second.get(["order"]));
  expect(first.get<string[]>(["order"])?.sort()).toEqual(["a", "b"]);
  await a.destroy();
  await b.destroy();
});

test("rejects sparse arrays before partially replacing a snapshot", async () => {
  const model = new DocumentModelImpl(new YjsDoc("invalid-list"));
  model.pluginData.getPluginData("keep").set([], true);
  expect(() => model.loadSnapshot({ version: 9, pluginData: { bad: new Array(1) } })).toThrow();
  expect(model.pluginData.getAll()).toEqual({ keep: true });
  await model.destroy();
});

test("releases subscriptions when a document is closed before its storage", async () => {
  const crdt = new YjsDoc("retained-storage");
  const model = new DocumentModelImpl(crdt);
  const notify = jest.fn();
  model.pluginData.getPluginData("list").subscribe(notify);
  const release = jest.spyOn(crdt, "destroy").mockResolvedValueOnce(undefined);
  await model.destroy();
  release.mockRestore();
  const next = new DocumentModelImpl(crdt);
  next.pluginData.getPluginData("list").splice([], 0, 0, 1);
  expect(notify).not.toHaveBeenCalled();
  await next.destroy();
});

test("observes one map key across creation, batched edits, deletion and replacement", async () => {
  const model = new DocumentModelImpl(new YjsDoc("plugin-key"));
  const node = model.pluginData.getPluginData("node");
  node.set(["done"], false);
  const values: (string | undefined)[] = [];
  const off = node.subscribe(["text"], () => values.push(node.get<string>(["text"])));
  node.set(["done"], true);
  expect(values).toEqual([]);
  model.history.batchUpdates(() => {
    node.set(["text"], "first");
    node.set(["text"], "second");
  });
  node.delete(["text"]);
  model.pluginData.getPluginData("node").set([], { text: "restored" });
  off();
  node.set(["text"], "ignored");
  expect(values).toEqual(["second", undefined, "restored"]);
  expect(() => node.subscribe(["__proto__"], jest.fn())).toThrow();
  await model.destroy();
});

test("observes a list position across shifts and ignores edits inside other items", async () => {
  const model = new DocumentModelImpl(new YjsDoc("plugin-index"));
  const list = model.pluginData.getPluginData("list");
  list.splice([], 0, 0, { n: 1 }, { n: 2 });
  const values: (string | { n: number } | undefined)[] = [];
  const off = list.subscribe([0], () => values.push(list.get<string | { n: number }>([0])));
  list.set([1, "n"], 3);
  list.set([0, "n"], 4);
  list.splice([], 0, 1);
  list.splice([], 0, 0, "new");
  off();
  list.splice([], 0, 1);
  expect(values).toEqual([{ n: 4 }, { n: 3 }, "new"]);
  expect(() => list.subscribe([-1], jest.fn())).toThrow();
  await model.destroy();
});

test("replaces a range atomically and isolates subscriptions by namespace", async () => {
  const model = new DocumentModelImpl(new YjsDoc("plugin-range"));
  const a = model.pluginData.getPluginData(" a ");
  const b = model.pluginData.getPluginData("b");
  a.set(["order"], [1, 2, 3]);
  const seen: (number[] | undefined)[] = [];
  const off = a.subscribe(() => seen.push(a.get<number[]>(["order"])));
  b.set(["order"], [9]);
  expect(() => a.splice(["order"], 1, 1, NaN)).toThrow();
  expect(a.get(["order"])).toEqual([1, 2, 3]);
  a.splice(["order"], 1, 1, 4, 5);
  expect(seen).toEqual([[1, 4, 5, 3]]);
  expect(b.get()).toEqual({ order: [9] });
  off();
  await model.destroy();
});

test("merges nested patches from peers sharing the same initial maps", async () => {
  const left = new YjsDoc("patch-left");
  const right = new YjsDoc("patch-right");
  const a = new DocumentModelImpl(left);
  const b = new DocumentModelImpl(right);
  const first = a.pluginData.getPluginData("visual");
  const second = b.pluginData.getPluginData("visual");
  first.set([], { position: { x: 0, y: 0 }, visible: true });
  sync(left, right);
  first.patch([], { position: { x: 1 } });
  second.patch([], { position: { y: 2 } });
  sync(left, right);
  expect(first.get()).toEqual({ position: { x: 1, y: 2 }, visible: true });
  expect(second.get()).toEqual(first.get());
  await a.destroy();
  await b.destroy();
});

test("rejects patches on missing targets and validates all fields before writing", async () => {
  const model = new DocumentModelImpl(new YjsDoc("patch-validation"));
  const data = model.pluginData.getPluginData("visual");
  expect(() => data.patch(["missing"], { x: 1 })).toThrow(TypeError);
  expect(data.get()).toBeUndefined();
  data.set([], { x: 0 });
  expect(() => data.patch(["x"], {})).toThrow(TypeError);
  expect(() => data.patch([], { x: 1, nested: { y: NaN } })).toThrow();
  expect(data.get()).toEqual({ x: 0 });
  await model.destroy();
});

test("reports relative paths once per plugin across edits, history and removal", async () => {
  const model = new DocumentModelImpl(new YjsDoc("changed-paths"));
  const visual = model.pluginData.getPluginData("visual");
  const other = model.pluginData.getPluginData("other");
  const changed = jest.fn();
  const stop = visual.subscribe(changed);
  const neighbor = jest.fn();
  other.subscribe(neighbor);
  expect(changed).not.toHaveBeenCalled();
  visual.set([], { nodes: [{ x: 0, y: 1 }], order: [] });
  expect(changed).toHaveBeenCalledWith([[]]);
  model.history.clear();
  model.history.batchUpdates(() => {
    visual.patch(["nodes", 0], { x: 2, y: 3 });
    visual.splice(["order"], 0, 0, "a");
    other.set([], true);
  });
  const paths = expect.arrayContaining([["nodes", 0, "x"], ["nodes", 0, "y"], ["order"]]);
  expect(changed).toHaveBeenCalledTimes(2);
  expect(changed).toHaveBeenLastCalledWith(paths);
  expect(changed.mock.calls[1][0]).toHaveLength(3);
  expect(neighbor).toHaveBeenCalledWith([[]]);
  model.history.undo();
  expect(changed).toHaveBeenCalledTimes(3);
  expect(changed).toHaveBeenLastCalledWith(paths);
  model.history.redo();
  expect(changed).toHaveBeenCalledTimes(4);
  expect(changed).toHaveBeenLastCalledWith(paths);
  visual.delete();
  expect(changed).toHaveBeenLastCalledWith([[]]);
  stop();
  visual.set([], {});
  expect(changed).toHaveBeenCalledTimes(5);
  await model.destroy();
});

test("keeps repeated namespace subscriptions independent and protects shared paths", async () => {
  const model = new DocumentModelImpl(new YjsDoc("shared-paths"));
  const data = model.pluginData.getPluginData("notes");
  data.set([], { title: "First" });
  const seen: string[] = [];
  const listener = jest.fn();
  const stop = data.subscribe(listener);
  data.subscribe(listener);
  data.subscribe((paths) => {
    expect(Object.isFrozen(paths)).toBe(true);
    expect(Object.isFrozen(paths[0])).toBe(true);
    seen.push(paths[0].join("."));
  });
  data.set(["title"], "Second");
  expect(listener).toHaveBeenCalledTimes(2);
  stop();
  data.delete(["title"]);
  expect(listener).toHaveBeenCalledTimes(3);
  expect(seen).toEqual(["title", "title"]);
  await model.destroy();
});

test("filters a transaction to matching paths and preserves plugin-relative addresses", async () => {
  const model = new DocumentModelImpl(new YjsDoc("filtered-paths"));
  const data = model.pluginData.getPluginData("visual");
  data.set([], { nodes: { a: { x: 0, y: 1 }, b: { x: 0 } }, order: ["a", "b"] });
  const changed = jest.fn();
  const shifted = jest.fn();
  data.subscribe(["nodes", "a"], changed);
  data.subscribe(["order", 1], shifted);
  model.history.batchUpdates(() => {
    data.patch(["nodes"], { a: { x: 2, y: 3 }, b: { x: 4 } });
    data.splice(["order"], 0, 1);
  });
  expect(changed).toHaveBeenCalledTimes(1);
  expect(changed).toHaveBeenCalledWith(
    expect.arrayContaining([
      ["nodes", "a", "x"],
      ["nodes", "a", "y"],
    ]),
  );
  expect(changed.mock.calls[0][0]).toHaveLength(2);
  expect(Object.isFrozen(changed.mock.calls[0][0])).toBe(true);
  expect(shifted).toHaveBeenCalledWith([["order"]]);
  data.delete(["nodes"]);
  expect(changed).toHaveBeenLastCalledWith([["nodes"]]);
  data.delete();
  expect(changed).toHaveBeenLastCalledWith([[]]);
  await model.destroy();
});
