import { createReactEditor } from "../../../editor/react-editor";
import { createTestCoreEditor } from "../../../test-utils";
import { SideLayoutRegistry } from "../registry";
import type { SideBlockRegistration } from "../types";

/**
 * Renders no DOM in the registry tests.
 *
 * @returns Null because only registration ownership is under test.
 */
function TestSideBlock() {
  return null;
}

test("owns registrations by extension and releases their types on uninstall", async () => {
  const editor = await createTestCoreEditor();
  const reactEditor = createReactEditor({ editor });
  const definition: SideBlockRegistration = {
    type: "test.note",
    render: TestSideBlock,
    layout: { layers: ["one", "two"], offset: -8 },
  };
  const registry = new SideLayoutRegistry();
  const revisions: number[] = [];
  const unsubscribe = registry.subscribe(() => revisions.push(registry.revision));
  const remove = reactEditor.extensions.install({
    id: "test.notes",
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
    reactEditor.extensions.install({
      id: "test.failed-notes",
      setup: (runtime) => {
        runtime.extensions.registerCleanup(registry.register(definition));
        throw new Error("setup failed");
      },
    }),
  ).toThrow("setup failed");
  expect(registry.get(definition.type)).toBeUndefined();
  unsubscribe();
  await reactEditor.destroy();
  await editor.destroy();
});

test("rejects invalid layout before publishing a registration", () => {
  const registry = new SideLayoutRegistry();
  for (const layout of [{ offset: Number.NaN }, { layers: [] }, { layers: [" "] }]) {
    expect(() =>
      registry.register({
        type: "test.note",
        render: TestSideBlock,
        layout,
      }),
    ).toThrow(TypeError);
  }
  expect(registry.revision).toBe(0);
});
