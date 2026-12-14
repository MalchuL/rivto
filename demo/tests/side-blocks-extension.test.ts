import assert from "node:assert/strict";
import test from "node:test";
import { YjsDoc } from "@chulane/crdt-doc";
import { DocumentModelImpl } from "@chulane/document-model";
import { createDocumentEditor } from "@chulane/rivto";
import { createReactEditor } from "@chulane/rivto-react";
import { sideBlocksExtension } from "../src/editor-sides/side-blocks-extension.ts";
import {
  SIDE_BLOCK_PAGE_TYPE,
  SIDE_BLOCK_STORAGE_TYPE,
} from "../src/editor-sides/side-block-page.ts";

test("rolls back both structural registrations on a conflict and supports disposal and reinstall", async () => {
  const document = new DocumentModelImpl(new YjsDoc(crypto.randomUUID()));
  const core = createDocumentEditor({ document });
  const editor = createReactEditor({ editor: core });
  try {
    const releaseConflict = core.blockRegistry.defineBlock({ type: SIDE_BLOCK_STORAGE_TYPE });
    assert.throws(() => editor.extensions.install(sideBlocksExtension()), /registered/);
    assert.deepEqual(core.blockRegistry.has(SIDE_BLOCK_PAGE_TYPE), false);
    assert.deepEqual(editor.renderers.has(SIDE_BLOCK_PAGE_TYPE), false);
    assert.deepEqual(core.blockRegistry.has(SIDE_BLOCK_STORAGE_TYPE), true);
    releaseConflict();
    for (let install = 0; install < 2; install++) {
      const dispose = editor.extensions.install(sideBlocksExtension());
      for (const type of [SIDE_BLOCK_PAGE_TYPE, SIDE_BLOCK_STORAGE_TYPE]) {
        assert.deepEqual(core.blockRegistry.has(type), true);
        assert.deepEqual(editor.renderers.has(type), true);
      }
      assert.deepEqual(editor.surfaces.getEditorWrappers("block"), []);
      dispose();
      for (const type of [SIDE_BLOCK_PAGE_TYPE, SIDE_BLOCK_STORAGE_TYPE]) {
        assert.deepEqual(core.blockRegistry.has(type), false);
        assert.deepEqual(editor.renderers.has(type), false);
      }
    }
  } finally {
    await editor.destroy();
    await core.destroy();
    await document.destroy();
  }
});
