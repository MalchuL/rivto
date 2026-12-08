import { BlockEditorController } from "../../editor/block-editor-controller";
import { TestBlockEditorAdapter } from "../../test-utils/test-block-editor-adapter";
import { EditorSideRegistry } from "../registry";
import type { EditorSideRegistration } from "../types";

/**
 * Renders no DOM in the registry tests.
 *
 * @returns Null because only registration ownership is under test.
 */
function TestEditorSide() {
  return null;
}

test("owns registrations by extension and releases their types on uninstall", () => {
  const editor = new BlockEditorController({ adapter: new TestBlockEditorAdapter() });
  const definition: EditorSideRegistration = {
    type: "test.note",
    render: TestEditorSide,
    layout: { layers: ["one", "two"], offset: -8 },
  };
  const registry = new EditorSideRegistry();
  const revisions: number[] = [];
  const unsubscribe = registry.subscribe(() => revisions.push(registry.revision));
  const remove = editor.extensions.register("test.notes", {
    setup: (runtime) => {
      runtime.extensions.registerCleanup(registry.register(definition));
    },
  });
  expect(registry.get(definition.type)).toBe(definition);
  expect(() => registry.register(definition)).toThrow("already registered");
  remove();
  expect(registry.get(definition.type)).toBeUndefined();
  expect(revisions).toEqual([1, 2]);
  expect(() =>
    editor.extensions.register("test.failed-notes", {
      setup: (runtime) => {
        runtime.extensions.registerCleanup(registry.register(definition));
        throw new Error("setup failed");
      },
    }),
  ).toThrow(AggregateError);
  expect(registry.get(definition.type)).toBeUndefined();
  unsubscribe();
  editor.destroy();
});

test("rejects invalid layout before publishing a registration", () => {
  const registry = new EditorSideRegistry();
  for (const layout of [{ offset: Number.NaN }, { layers: [] }, { layers: [" "] }]) {
    expect(() =>
      registry.register({
        type: "test.note",
        render: TestEditorSide,
        layout,
      }),
    ).toThrow(TypeError);
  }
  expect(registry.revision).toBe(0);
});
