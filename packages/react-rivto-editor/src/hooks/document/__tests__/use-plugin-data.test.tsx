/** @jest-environment ./jest-browser-environment.mjs */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { createTestCoreEditor, createTestReactEditor, TestPanel } from "../../../test-utils";
import { usePluginData, type UsePluginDataResult } from "../use-plugin-data";

const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
const previous = environment.IS_REACT_ACT_ENVIRONMENT;
beforeAll(() => {
  environment.IS_REACT_ACT_ENVIRONMENT = true;
});
afterAll(() => {
  environment.IS_REACT_ACT_ENVIRONMENT = previous;
});

test("observes only related paths and preserves identity for equivalent inline paths", async () => {
  const editor = await createTestCoreEditor();
  const panel = createTestReactEditor({ editor });
  const root = createRoot(document.createElement("div"));
  const { pluginData } = editor.getDocument();
  const renders: UsePluginDataResult<Record<string, unknown>>[] = [];
  const Probe = ({ id }: { id: string }) => {
    renders.push(usePluginData("demo", ["items", id]));
    return null;
  };
  const show = (id: string) =>
    act(() =>
      root.render(
        <TestPanel panel={panel}>
          <Probe id={id} />
        </TestPanel>,
      ),
    );
  try {
    show("a");
    expect(renders.at(-1)?.data).toBeUndefined();
    expect(pluginData.get("demo")).toBeUndefined();
    act(() => pluginData.set("demo", { items: { a: { nested: { count: 1 } }, b: {} } }));
    const snapshot = renders.at(-1)!;
    expect(snapshot.data).toEqual({ nested: { count: 1 } });
    show("a");
    expect(renders.at(-1)?.data).toBe(snapshot.data);
    expect(renders.at(-1)?.operations).toBe(snapshot.operations);
    const count = renders.length;
    act(() => pluginData.setField("demo", ["items", "b", "other"], 1));
    act(() => pluginData.set("other", true));
    expect(renders).toHaveLength(count);
    act(() => pluginData.setField("demo", ["items", "a", "nested", "count"], 2));
    expect(renders.at(-1)?.data).toEqual({ nested: { count: 2 } });
    show("b");
    expect(renders.at(-1)?.data).toEqual({ other: 1 });
    act(() => pluginData.setField("demo", "items", {}));
    expect(renders.at(-1)?.data).toBeUndefined();
    expect(() => snapshot.operations.setField("late", true)).toThrow(/parent/);
    expect(pluginData.getField("demo", "items")).toEqual({});
  } finally {
    act(() => root.unmount());
    panel.editor.destroy();
    await editor.destroy();
  }
});

test("writes through the selected document history and updates namespace and leaf reads", async () => {
  const editor = await createTestCoreEditor();
  const panel = createTestReactEditor({ editor });
  const root = createRoot(document.createElement("div"));
  let record: UsePluginDataResult<{ enabled: boolean }>;
  let leaf: boolean | undefined;
  const Probe = () => {
    record = usePluginData<{ enabled: boolean }>("demo");
    leaf = usePluginData<boolean>("demo", "enabled").data;
    return null;
  };
  try {
    act(() =>
      root.render(
        <TestPanel panel={panel}>
          <Probe />
        </TestPanel>,
      ),
    );
    act(() => record.operations.setField("enabled", true));
    expect(record!.data).toEqual({ enabled: true });
    expect(leaf).toBe(true);
    act(() => {
      editor.history.undo();
    });
    expect(leaf).toBeUndefined();
    act(() => {
      editor.history.redo();
    });
    expect(leaf).toBe(true);
  } finally {
    act(() => root.unmount());
    panel.editor.destroy();
    await editor.destroy();
  }
});
