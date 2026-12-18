/** @jest-environment ./jest-browser-environment.mjs */
import { createTestCoreEditor, createTestReactEditor } from "../../test-utils";
import {
  EdgelessSelectionRuntime,
  getEdgelessRuntime,
} from "../built-ins/selection/edgeless-runtime";
import { edgelessSelectionExtension } from ".";
import { EdgelessSelectionController } from "./edgeless-selection-controller";

const jestApi = (import.meta as ImportMeta & { jest: typeof jest }).jest;

it("rolls back acquired pointer registrations when setup fails, even if cleanup also throws", async () => {
  const core = await createTestCoreEditor();
  const panel = createTestReactEditor({ editor: core });
  const root = document.createElement("div");
  const controller = new EdgelessSelectionController(
    root,
    panel.elements,
    panel.keyboard,
    new EdgelessSelectionRuntime(panel),
    panel.editor.extensions.shared,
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

/**
 * Creates a mounted selection controller with one object containing a third-party control.
 *
 * @returns Canvas fixture and a disposer for its panel, editor, DOM, and document.
 */
async function createPointerFixture() {
  const core = await createTestCoreEditor({ mode: "edgeless" });
  const panel = createTestReactEditor({ editor: core, extensions: [edgelessSelectionExtension()] });
  const shared = panel.editor.extensions.shared;
  const selection = getEdgelessRuntime(panel);
  const root = document.createElement("div");
  const object = document.createElement("div");
  const id = core.elements.insertElement({
    type: "rectangle",
    frame: { x: 0, y: 0, width: 10, height: 10 },
    zIndex: 0,
    props: {},
  }).id;
  root.tabIndex = 0;
  object.dataset.edgelessObjectKind = "rectangle";
  object.dataset.edgelessObjectId = id;
  object.innerHTML = '<div class="acme:control second-class"><span></span></div>';
  const child = object.querySelector("span")!;
  root.append(object);
  document.body.append(root);
  panel.setRoot(root);
  const { elements, keyboard, events } = panel;
  const controller = new EdgelessSelectionController(root, elements, keyboard, selection, shared);
  const release = controller.install(events);
  return {
    id,
    shared,
    selection,
    /**
     * Sends a pointer press through the panel event registry to the control's descendant.
     *
     * @returns Any synchronous selection change has been applied.
     */
    press() {
      root.focus();
      child.dispatchEvent(new MouseEvent("pointerdown", { button: 0, bubbles: true }));
    },
    /**
     * Releases the mounted selection controller and editor resources.
     *
     * @returns Resolves after the fixture's document has been destroyed.
     */
    async dispose() {
      release();
      await panel.editor.destroy();
      root.remove();
      await core.destroy();
    },
  };
}

it("keeps contributed control descendants interactive only in the owning canvas until the final claim is gone", async () => {
  const first = await createPointerFixture();
  const second = await createPointerFixture();
  try {
    const releaseOne = first.shared.contribute("edgeless.controlClass", "acme:control");
    const releaseTwo = first.shared.contribute("edgeless.controlClass", "acme:control");
    first.shared.contribute("edgeless.controlClass", "acme:control second-class");
    first.shared.contribute("edgeless.controlClass", "");
    first.press();
    expect(first.selection.get().items).toEqual([]);
    second.press();
    expect(second.selection.get().items).toEqual([second.id]);

    releaseOne();
    first.press();
    expect(first.selection.get().items).toEqual([]);
    releaseTwo();
    first.press();
    expect(first.selection.get().items).toEqual([first.id]);
  } finally {
    await second.dispose();
    await first.dispose();
  }
});
