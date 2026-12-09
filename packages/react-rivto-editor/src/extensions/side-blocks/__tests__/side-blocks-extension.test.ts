import { createTestCoreEditor, createTestReactEditor } from "../../../test-utils";
import { sideBlocksExtension } from "../side-blocks-extension";
import { SIDE_BLOCK_PAGE_TYPE, SIDE_BLOCK_STORAGE_TYPE } from "../constants";

test("rolls back both structural registrations on a conflict and supports disposal and reinstall", async () => {
  const core = await createTestCoreEditor();
  const { editor } = createTestReactEditor({ editor: core });
  try {
    const releaseConflict = core.blockRegistry.defineBlock({ type: SIDE_BLOCK_STORAGE_TYPE });
    expect(() => editor.extensions.install(sideBlocksExtension())).toThrow(/registered/);
    expect(core.blockRegistry.has(SIDE_BLOCK_PAGE_TYPE)).toBe(false);
    expect(editor.renderers.has(SIDE_BLOCK_PAGE_TYPE)).toBe(false);
    expect(core.blockRegistry.has(SIDE_BLOCK_STORAGE_TYPE)).toBe(true);
    releaseConflict();
    for (let install = 0; install < 2; install++) {
      const dispose = editor.extensions.install(sideBlocksExtension());
      for (const type of [SIDE_BLOCK_PAGE_TYPE, SIDE_BLOCK_STORAGE_TYPE]) {
        expect(core.blockRegistry.has(type)).toBe(true);
        expect(editor.renderers.has(type)).toBe(true);
      }
      expect(editor.surfaces.getEditorWrappers("block")).toEqual([]);
      dispose();
      for (const type of [SIDE_BLOCK_PAGE_TYPE, SIDE_BLOCK_STORAGE_TYPE]) {
        expect(core.blockRegistry.has(type)).toBe(false);
        expect(editor.renderers.has(type)).toBe(false);
      }
    }
  } finally {
    await editor.destroy();
    await core.destroy();
  }
});
