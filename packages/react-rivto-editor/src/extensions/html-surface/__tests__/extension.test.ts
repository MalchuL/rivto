import { ReactEditor } from "../../../editor/react-editor";
import { createTestCoreEditor } from "../../../test-utils";
import { HTML_BLOCK_TYPE, HTML_ELEMENT_TYPE, UNSAFE_HTML_BLOCK_TYPE } from "../constants";
import { htmlSurfaceExtension } from "../extension";

const jestApi = (import.meta as ImportMeta & { jest: typeof jest }).jest;
let core: Awaited<ReturnType<typeof createTestCoreEditor>>;
let editor: ReactEditor;

beforeEach(async () => {
  core = await createTestCoreEditor();
  editor = new ReactEditor({ editor: core });
});

afterEach(async () => {
  jestApi.restoreAllMocks();
  try {
    editor.destroy();
  } finally {
    await core.destroy();
  }
});

/**
 * Checks the registrations from both HTML surfaces after teardown or rollback.
 *
 * @returns After confirming the registries no longer expose the installed entries.
 */
function expectRegistrationsReleased(): void {
  expect(editor.blockRegistry.has(HTML_BLOCK_TYPE)).toBe(false);
  expect(editor.blockRegistry.has(UNSAFE_HTML_BLOCK_TYPE)).toBe(false);
  expect(editor.surfaces.getBlockSlotRegistrations()).toEqual([]);
  expect(editor.elementTypes.get(HTML_ELEMENT_TYPE)).toBeUndefined();
  expect(editor.edgelessToolbar.getTool(`element:${HTML_ELEMENT_TYPE}`)).toBeUndefined();
  expect(editor.blockContextMenu.getAll()).toEqual([]);
}

/** Name of a publication inside HTML extension setup. */
type RegistrationTarget = "menu" | "element type" | "element slot";

/**
 * Provides direct registration and observation for the same registries used by the HTML extension.
 *
 * @param target - Registration whose publication should fail.
 * @param hasElementSlot - Whether the expected slot is visible to a matching element.
 * @returns The registry and callbacks to register and inspect its contribution.
 */
function getRegistrationTarget(target: RegistrationTarget, hasElementSlot: () => boolean) {
  return {
    menu: {
      registry: editor.blockContextMenu,
      published: () => editor.blockContextMenu.getAll().length > 0,
      register: () =>
        editor.blockContextMenu.register({ id: "direct", title: "Direct", execute: () => {} }),
    },
    "element type": {
      registry: editor.elementTypes,
      published: () => !!editor.elementTypes.get(HTML_ELEMENT_TYPE),
      register: () =>
        editor.elementTypes.register({
          definition: { type: HTML_ELEMENT_TYPE },
          render: () => null,
        }),
    },
    "element slot": {
      registry: editor.surfaces,
      published: hasElementSlot,
      register: () =>
        editor.surfaces.registerElementSlot({ position: "right", component: () => null }),
    },
  }[target];
}

test.each(["menu", "element type", "element slot"] as const)(
  "rolls back HTML installation when a subscriber rejects the added %s",
  (target) => {
    const failure = new Error(`Rejected ${target}`);
    const sample = editor.elements.insertElement({
      type: "rectangle",
      frame: { x: 0, y: 0, width: 100, height: 80 },
      zIndex: 1,
    });
    const slotProps = {
      element: { ...editor.elements.getElementNode(sample.id)!, type: HTML_ELEMENT_TYPE },
      mode: "edgeless" as const,
      selected: false,
    };
    const getSlots = () => editor.surfaces.getElementSlots("right", slotProps);
    const { registry, published, register } = getRegistrationTarget(
      target,
      () => getSlots().length > 0,
    );
    const stop = registry.subscribe(() => {
      if (published()) {
        throw failure;
      }
    });
    const dispose = jestApi.fn();
    const extension = htmlSurfaceExtension({
      permissions: () => ({
        read: () => "denied",
        write: () => {},
        subscribe: () => () => {},
        dispose,
      }),
    });
    try {
      expect(() => editor.extensions.install(extension)).toThrow(failure);
      expectRegistrationsReleased();
      expect(editor.elementRegistry.get(HTML_ELEMENT_TYPE)).toBeUndefined();
      expect(getSlots()).toEqual([]);
      expect(dispose).toHaveBeenCalledTimes(1);
      expect(register).toThrow(failure);
      expectRegistrationsReleased();
      expect(editor.elementRegistry.get(HTML_ELEMENT_TYPE)).toBeUndefined();
      expect(getSlots()).toEqual([]);
    } finally {
      stop();
    }
    const remove = editor.extensions.install(extension);
    expect(getSlots()).toHaveLength(1);
    remove();
  },
);

test("rolls back earlier HTML registrations and retains the setup failure alongside a cleanup failure", () => {
  const setupFailure = new Error("element slot rejected");
  const cleanupFailure = new Error("menu cleanup observer failed");
  const disposePermissions = jestApi.fn();
  const extension = htmlSurfaceExtension({
    permissions: () => ({
      read: () => "denied",
      write: jestApi.fn(),
      subscribe: () => jestApi.fn(),
      dispose: disposePermissions,
    }),
  });
  jestApi.spyOn(editor.surfaces, "registerElementSlot").mockImplementationOnce(() => {
    expect(editor.elementTypes.get(HTML_ELEMENT_TYPE)).toBeDefined();
    throw setupFailure;
  });
  const stop = editor.blockContextMenu.subscribe(() => {
    if (editor.blockContextMenu.getAll().length === 0) {
      throw cleanupFailure;
    }
  });
  try {
    expect(() => editor.extensions.install(extension)).toThrow(
      expect.objectContaining({ errors: [setupFailure, cleanupFailure] }),
    );
  } finally {
    stop();
  }
  expectRegistrationsReleased();
  expect(disposePermissions).toHaveBeenCalledTimes(1);

  editor.extensions.install(extension)();
  expect(disposePermissions).toHaveBeenCalledTimes(2);
});

test("releases the element type and permissions after a throwing element slot teardown", () => {
  const failure = new Error("element slot cleanup observer failed");
  const released: string[] = [];
  const remove = editor.extensions.install(
    htmlSurfaceExtension({
      permissions: () => ({
        read: () => "denied",
        write: jestApi.fn(),
        subscribe: () => jestApi.fn(),
        dispose: () => released.push("permissions"),
      }),
    }),
  );
  const stopWatchingSlots = editor.surfaces.subscribe(() => {
    if (editor.elementTypes.get(HTML_ELEMENT_TYPE)) {
      released.push("slot");
      throw failure;
    }
  });
  const stopWatchingTypes = editor.elementTypes.subscribe(() => released.push("element"));
  try {
    expect(remove).toThrow(failure);
    expect(released).toEqual(["slot", "element", "permissions"]);
    expect(remove).not.toThrow();
    expect(released).toEqual(["slot", "element", "permissions"]);
    expectRegistrationsReleased();
  } finally {
    stopWatchingTypes();
    stopWatchingSlots();
  }
});
