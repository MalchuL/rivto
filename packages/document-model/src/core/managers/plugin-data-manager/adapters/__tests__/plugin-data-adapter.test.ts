/** Checks typed access through the public package entry point against live plugin data. */
import type { PortableValue } from "@chulane/rivto-utils";
import { YjsDoc } from "@chulane/crdt-doc";
import { DocumentModelImpl, PluginDataAdapter } from "../../../../../index";

type PageRoots = {
  pageRootId: string;
  storageRootId: string;
};

test("binds a copy of the path and creates the structure only when missing", async () => {
  const model = new DocumentModelImpl(new YjsDoc("plugin-adapter"));
  const data = model.pluginData.getPluginData("notes");
  const path = ["pages", "one"];
  const roots = new PluginDataAdapter<PageRoots>(data, path);
  path[1] = "two";
  expect(roots.get()).toBeUndefined();
  expect(data.get()).toBeUndefined();

  const create = jest.fn(() => ({ pageRootId: "a", storageRootId: "b" }));
  const first = roots.getOrCreate(create);
  first.pageRootId = "changed";
  expect(roots.getOrCreate(create)).toEqual({ pageRootId: "a", storageRootId: "b" });
  expect(create).toHaveBeenCalledTimes(1);
  expect(data.get(path)).toBeUndefined();

  data.delete(["pages", "one"]);
  expect(roots.getOrCreate(create)).toEqual({ pageRootId: "a", storageRootId: "b" });
  expect(create).toHaveBeenCalledTimes(2);
  await model.destroy();
});

test("reads live edits and preserves sibling records and document history", async () => {
  const model = new DocumentModelImpl(new YjsDoc("plugin-adapter-history"));
  const data = model.pluginData.getPluginData("notes");
  const roots = new PluginDataAdapter<PageRoots>(data, ["page"]);
  data.set(["order"], ["a"]);
  data.set(["page"], { pageRootId: "first", storageRootId: "storage" });
  model.history.clear();
  model.history.batchUpdates(() => roots.set({ pageRootId: "second", storageRootId: "storage" }));
  expect(data.get(["page", "pageRootId"])).toBe("second");
  expect(data.get(["order"])).toEqual(["a"]);
  model.history.undo();
  expect(roots.get()?.pageRootId).toBe("first");
  model.history.redo();
  expect(roots.get()?.pageRootId).toBe("second");
  await model.destroy();
});

test("keeps an explicit null and propagates initialization and storage failures", async () => {
  const model = new DocumentModelImpl(new YjsDoc("plugin-adapter-validation"));
  const data = model.pluginData.getPluginData("notes");
  const value = new PluginDataAdapter<number | null>(data, ["value"]);
  expect(() =>
    value.getOrCreate(() => {
      throw new Error("Missing input");
    }),
  ).toThrow("Missing input");
  expect(() => value.set(NaN)).toThrow();
  expect(data.get()).toBeUndefined();
  value.set(null);
  expect(value.getOrCreate(() => 1)).toBeNull();
  await model.destroy();
});

test("uses portable values by default and rejects non-portable plugin types", async () => {
  const model = new DocumentModelImpl(new YjsDoc("portable-plugin-types"));
  const data = model.pluginData.getPluginData("notes");
  const adapter = new PluginDataAdapter(data, ["entry"]);
  adapter.set({ labels: ["pinned", null], count: 3, open: true });
  const entry: PortableValue | undefined = adapter.get();
  const stored: PortableValue | undefined = data.get(["entry"]);
  expect(entry).toEqual(stored);
  // @ts-expect-error Dates cannot be stored even inside a record.
  expect(() => data.set(["entry"], { created: new Date() })).toThrow();
  // @ts-expect-error Undefined is reserved for absent data.
  expect(() => data.splice(["list"], 0, 0, undefined)).toThrow();
  // @ts-expect-error A function is not a portable adapter value.
  expect(() => adapter.set(() => true)).toThrow();
  expect(data.get(["entry"])).toEqual(entry);
  await model.destroy();
});

test("patches only supplied fields in one notification and undo step", async () => {
  const model = new DocumentModelImpl(new YjsDoc("adapter-patch"));
  const data = model.pluginData.getPluginData("visual");
  type Settings = { position: { x: number; y: number }; labels: string[]; title: string | null };
  const settings = new PluginDataAdapter<Settings>(data, ["settings"]);
  const initial = { position: { x: 0, y: 2 }, labels: ["a", "b"], title: "test" };
  settings.set(initial);
  model.history.clear();
  const changed = jest.fn();
  const untouched = jest.fn();
  data.subscribe(["settings"], changed);
  data.subscribe(["settings", "position", "y"], untouched);
  settings.patch({ position: { x: 1 }, labels: ["c"], title: null });
  expect(settings.get()).toEqual({ position: { x: 1, y: 2 }, labels: ["c"], title: null });
  expect(changed).toHaveBeenCalledTimes(1);
  expect(untouched).not.toHaveBeenCalled();
  model.history.undo();
  expect(settings.get()).toEqual(initial);
  // @ts-expect-error Nested coordinates must be numbers.
  expect(() => settings.patch({ position: { x: new Date() } })).toThrow();
  await model.destroy();
});
