import { createTestCoreEditor, createTestReactEditor } from "../../test-utils";
import { edgelessVisualsExtension } from "../../extensions/edgeless/visuals/extension";
import { EdgelessEditor } from "./edgeless-editor";

test("projects document changes only while connected and preserves independent cameras across remount", async () => {
  const document = await createTestCoreEditor({ mode: "edgeless" });
  const panel = createTestReactEditor({
    editor: document,
    extensions: [edgelessVisualsExtension({ toolbar: false })],
  });
  const first = new EdgelessEditor(panel);
  const second = new EdgelessEditor(panel);
  try {
    const stopFirst = first.connect();
    const stopSecond = second.connect();
    const element = first.tools.operations.create({
      kind: "rectangle",
      frame: { x: 10, y: 20, width: 100, height: 80 },
    });
    first.canvas.viewState.set(element.id, { local: 1 });
    expect(first.canvas.getElement(element.id)?.frame.x).toBe(10);
    expect(second.canvas.getElement(element.id)?.frame.x).toBe(10);
    first.canvas.setCamera({ x: 45, y: 30, zoom: 1.5 });
    expect(second.canvas.camera.get()).toEqual({ x: 0, y: 0, zoom: 1 });
    stopFirst();
    panel.elements.updateElement(element.id, { frame: { x: 90 } });
    expect(first.canvas.getElement(element.id)?.frame.x).toBe(10);
    expect(second.canvas.getElement(element.id)?.frame.x).toBe(90);
    const stopRemount = first.connect();
    stopFirst();
    expect(first.canvas.getElement(element.id)?.frame.x).toBe(90);
    expect(first.canvas.camera.get()).toEqual({ x: 45, y: 30, zoom: 1.5 });
    panel.elements.updateElement(element.id, { frame: { x: 120 } });
    expect(first.canvas.getElement(element.id)?.frame.x).toBe(120);
    expect(first.canvas.viewState.get(element.id)).toEqual({ local: 1 });
    stopRemount();
    document.elements.removeElement(element.id);
    expect(first.canvas.viewState.get(element.id)).toEqual({ local: 1 });
    first.connect()();
    expect(first.canvas.viewState.get(element.id)).toEqual({});
    stopSecond();
  } finally {
    first.dispose();
    second.dispose();
    await panel.editor.destroy();
    await document.destroy();
  }
});

test.each(["element", "group"])(
  "clears %s view state after deletion outside the viewport",
  async (kind) => {
    const document = await createTestCoreEditor({ mode: "edgeless" });
    const panel = createTestReactEditor({ editor: document });
    const first = new EdgelessEditor(panel);
    const second = new EdgelessEditor(panel);
    try {
      first.connect();
      second.connect();
      first.canvas.setViewport(500, 400);
      const frame = { x: 10, y: 20, width: 100, height: 80 };
      const item = panel.elements.insertElement({ type: "rectangle", frame, zIndex: 0 });
      const target =
        kind === "group"
          ? panel.elements.insertElement({ type: "group", frame, zIndex: 0, childIds: [item.id] })
          : item;
      first.canvas.viewState.set(item.id, { local: 1 });
      first.canvas.viewState.set(target.id, { local: 1 });
      expect(second.canvas.viewState.get(item.id)).toEqual({});
      second.canvas.viewState.set(item.id, { local: 2 });
      expect(first.canvas.visible.get()).toContain(item.id);
      first.canvas.setCamera({ x: -3000, y: 0, zoom: 1 });
      expect(first.canvas.visible.get()).not.toContain(item.id);
      expect(first.canvas.viewState.get(item.id)).toEqual({ local: 1 });

      document.history.clear();
      document.elements.removeElement(target.id);
      expect(document.elements.hasElement(item.id)).toBe(false);
      expect(first.canvas.viewState.get(item.id)).toEqual({});
      expect(first.canvas.viewState.get(target.id)).toEqual({});
      expect(second.canvas.viewState.get(item.id)).toEqual({});
      document.history.undo();
      expect(first.canvas.getElement(item.id)).toBeDefined();
      expect(first.canvas.viewState.get(item.id)).toEqual({});
    } finally {
      first.dispose();
      second.dispose();
      await panel.editor.destroy();
      await document.destroy();
    }
  },
);
