/** @jest-environment ./jest-browser-environment.mjs */
import { KEYBOARD_BINDING_IDS } from "../../../managers/keyboard/keymap";
import { createTestCoreEditor, createTestPanel, createTestReactEditor } from "../../../test-utils";
import {
  findEdgelessRuntime,
  getEdgelessRuntime,
} from "../../built-ins/selection/edgeless-runtime";
import {
  edgelessDeletionExtension,
  edgelessMovementExtension,
  edgelessSelectionExtension,
  edgelessTransformExtension,
} from "..";

/**
 * Creates a focusable DOM root that can receive real panel events.
 *
 * @returns Root owned by the test until removal.
 */
function canvasRoot(): HTMLDivElement {
  const root = document.createElement("div");
  root.dataset.rivtoSurface = "edgeless";
  root.tabIndex = 0;
  document.body.append(root);
  return root;
}

/**
 * Sends an exact keyboard shortcut through the mounted panel's native listener.
 *
 * @param root - Registered panel root receiving the keydown.
 * @param key - KeyboardEvent key to dispatch.
 * @returns True when the editor claimed the shortcut.
 */
function press(root: HTMLElement, key: string): boolean {
  return !root.dispatchEvent(
    new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
  );
}

test("moves only the receiving selection and restores exactly one binding when the provider returns", async () => {
  const core = await createTestCoreEditor({ mode: "edgeless" });
  const panel = createTestReactEditor({ editor: core });
  const duplicate = createTestPanel(panel.editor);
  const root = canvasRoot();
  const duplicateRoot = canvasRoot();
  const { extensions, keyboard } = panel.editor;
  try {
    panel.setRoot(root);
    duplicate.setRoot(duplicateRoot);
    const element = core.elements.insertElement({
      type: "rectangle",
      frame: { x: 10, y: 0, width: 10, height: 10 },
      zIndex: 0,
      props: {},
    });
    extensions.install(edgelessMovementExtension());
    expect(extensions.getMissingRequirements("movement.edgeless")).toEqual(["selection.edgeless"]);
    expect(press(root, "ArrowRight")).toBe(false);
    const removeSelection = extensions.install(edgelessSelectionExtension());
    root.focus();
    getEdgelessRuntime(panel).set([element.id]);
    expect(getEdgelessRuntime(duplicate).snapshot().items).toEqual([]);
    expect(press(root, "ArrowRight")).toBe(true);
    expect(press(duplicateRoot, "ArrowRight")).toBe(false);
    expect(core.elements.getElementNode(element.id)?.frame.x).toBe(11);

    removeSelection();
    expect(extensions.getExtension("movement.edgeless")).toBeUndefined();
    expect(press(root, "ArrowRight")).toBe(false);
    extensions.install(edgelessSelectionExtension());
    root.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    getEdgelessRuntime(panel).set([element.id]);
    const moveBindings = keyboard
      .list()
      .filter(({ id }) => id === KEYBOARD_BINDING_IDS.edgelessMoveRight);
    expect(moveBindings).toHaveLength(1);
    expect(press(root, "ArrowRight")).toBe(true);
    expect(core.elements.getElementNode(element.id)?.frame.x).toBe(12);
    await panel.editor.destroy();
    expect(findEdgelessRuntime(panel)).toBeUndefined();
    expect(findEdgelessRuntime(duplicate)).toBeUndefined();
    expect(core.selection.get()).toBeUndefined();
  } finally {
    await panel.editor.destroy();
    root.remove();
    duplicateRoot.remove();
    await core.destroy();
  }
});

test("releases the selection runtime when a mount observer throws during setup", async () => {
  const core = await createTestCoreEditor();
  const panel = createTestReactEditor({ editor: core });
  const { extensions } = panel.editor;
  const unsubscribe = extensions.subscribe(() => {
    throw new Error("mount observer failed");
  });
  try {
    try {
      expect(() => extensions.install(edgelessSelectionExtension())).toThrow();
    } finally {
      unsubscribe();
    }
    expect(extensions.getExtension("selection.edgeless")).toBeUndefined();
    expect(findEdgelessRuntime(panel)).toBeUndefined();
    expect(extensions.getComponents()).toEqual([]);

    const remove = extensions.install(edgelessSelectionExtension());
    expect(findEdgelessRuntime(panel)).toBeDefined();
    remove();
    expect(findEdgelessRuntime(panel)).toBeUndefined();
  } finally {
    await panel.editor.destroy();
    await core.destroy();
  }
});

test("suspends deletion and transform with the provider and deletes the receiving panel's selected card", async () => {
  const core = await createTestCoreEditor({ mode: "edgeless" });
  const panel = createTestReactEditor({ editor: core });
  const root = canvasRoot();
  const { extensions } = panel.editor;
  try {
    panel.setRoot(root);
    root.focus();
    const block = panel.blocks.insertBlock({ type: "paragraph", content: "Keep until Delete" });
    panel.editor.blockElements.reconcile();
    const card = panel.elements.getElementNodes().find((element) => element.type === "block")!;
    extensions.install(edgelessDeletionExtension());
    extensions.install(edgelessTransformExtension());
    expect(extensions.getComponents()).toHaveLength(0);

    const removeSelection = extensions.install(edgelessSelectionExtension());
    expect(extensions.getComponents()).toHaveLength(2);
    getEdgelessRuntime(panel).set([card.id]);
    removeSelection();
    expect(extensions.getComponents()).toHaveLength(0);
    expect(press(root, "Delete")).toBe(false);
    expect(panel.blocks.getBlockNode(block.id)).toBeDefined();

    extensions.install(edgelessSelectionExtension());
    getEdgelessRuntime(panel).set([card.id]);
    expect(press(root, "Delete")).toBe(true);
    expect(panel.blocks.getBlockNode(block.id)).toBeUndefined();
    expect(panel.elements.getElementNode(card.id)).toBeUndefined();
  } finally {
    await panel.editor.destroy();
    root.remove();
    await core.destroy();
  }
});
