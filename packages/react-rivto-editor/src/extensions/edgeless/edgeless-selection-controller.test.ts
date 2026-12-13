/** @jest-environment ./jest-browser-environment.mjs */
import { createStructuralSelection } from "@chulane/rivto";
import { createTestCoreEditor, createTestReactEditor } from "../../test-utils";
import { EdgelessSelectionRuntime } from "../built-ins/selection/edgeless-runtime";
import { EdgelessSelectionController } from "./edgeless-selection-controller";

const jestApi = (import.meta as ImportMeta & { jest: typeof jest }).jest;

it("releases block coverage in one update on a plain card press without transforms", async () => {
  const core = await createTestCoreEditor({ mode: "edgeless" });
  const panel = createTestReactEditor({ editor: core });
  const root = document.createElement("div");
  root.dataset.rivtoPanel = "selection-test";
  root.dataset.rivtoSurface = "edgeless";
  const card = document.createElement("section");
  root.append(card);
  document.body.append(root);
  panel.setRoot(root);
  const selection = new EdgelessSelectionRuntime(panel);
  const controller = new EdgelessSelectionController(
    root,
    panel.elements,
    panel.keyboard,
    selection,
  );
  const release = controller.install(panel.events);
  try {
    const block = core.blocks.insertBlock({ type: "paragraph", content: "Inside" });
    const element = core.elements.insertElement({
      type: "block",
      frame: { x: 0, y: 0, width: 300, height: 100 },
      props: { startBlockId: block.id, endBlockId: block.id },
      zIndex: 0,
    });
    card.dataset.edgelessRoot = element.id;
    panel.selection.set(createStructuralSelection([block.id]));
    card.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, ctrlKey: true }));
    expect(panel.selection.get()?.blocks).toHaveLength(1);
    expect(selection.get().items).toEqual([element.id]);
    const changed = jestApi.fn();
    const stop = selection.subscribe(changed);
    card.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    stop();
    expect(changed).toHaveBeenCalledTimes(1);
    expect(panel.selection.get()).toMatchObject({ blocks: [], elements: [element.id] });
  } finally {
    release();
    panel.destroy();
    await panel.editor.destroy();
    await core.destroy();
    root.remove();
  }
});

it("rolls back acquired pointer registrations when setup fails, even if cleanup also throws", async () => {
  const core = await createTestCoreEditor();
  const panel = createTestReactEditor({ editor: core });
  const root = document.createElement("div");
  const controller = new EdgelessSelectionController(
    root,
    panel.elements,
    panel.keyboard,
    new EdgelessSelectionRuntime(panel),
  );
  const first = jestApi.fn(() => {
    throw new Error("release failed");
  });
  const second = jestApi.fn();
  const register = jestApi
    .spyOn(panel.events, "register")
    .mockImplementationOnce(() => first)
    .mockImplementationOnce(() => second)
    .mockImplementationOnce(() => {
      throw new Error("registration failed");
    });
  try {
    expect(() => controller.install(panel.events)).toThrow(AggregateError);
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
    expect(() => controller.destroy()).not.toThrow();
    expect(first).toHaveBeenCalledTimes(1);
  } finally {
    register.mockRestore();
    controller.destroy();
    panel.editor.destroy();
    core.destroy();
  }
});
