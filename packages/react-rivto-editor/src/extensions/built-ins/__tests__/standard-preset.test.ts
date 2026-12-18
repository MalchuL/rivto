/** Standard preset lifecycle exercised through the editor's extension manager. */
import { createReactEditor } from "../../../editor/react-editor";
import { createTestCoreEditor } from "../../../test-utils";
import { historyExtension, standardPreset } from "../built-ins";

test("registers the preset children and releases their IDs and registrations with the parent", async () => {
  const document = await createTestCoreEditor({ registerWritingBlock: false });
  const editor = createReactEditor({ editor: document });
  try {
    const preset = standardPreset();
    const dispose = editor.extensions.install(preset);
    expect(editor.extensions.getExtension("rivto.standard")).toBe(preset);
    expect(editor.extensions.getExtension("block.default-writing")?.id).toBe(
      "block.default-writing",
    );
    expect(editor.extensions.getExtension("block.reset-empty")?.id).toBe("block.reset-empty");
    expect(() => editor.extensions.install(historyExtension())).toThrow(/history.*registered/);
    expect(editor.blockTypes.getDefinition("paragraph")).toBeDefined();

    dispose();
    expect(editor.extensions.getExtension("rivto.standard")).toBeUndefined();
    expect(editor.extensions.getExtension("block.default-writing")).toBeUndefined();
    expect(editor.extensions.getExtension("block.reset-empty")).toBeUndefined();
    expect(editor.blockTypes.getDefinition("paragraph")).toBeUndefined();
    expect(editor.extensions.getComponents()).toEqual([]);
    editor.extensions.install(standardPreset());
    dispose();
    expect(editor.extensions.getExtension("history")).toBeDefined();
  } finally {
    editor.destroy();
    await document.destroy();
  }
});

test("rolls back earlier preset children when an independently installed child ID conflicts", async () => {
  const document = await createTestCoreEditor({ registerWritingBlock: false });
  const editor = createReactEditor({ editor: document });
  try {
    const history = historyExtension();
    const disposeHistory = editor.extensions.install(history);
    expect(() => editor.extensions.install(standardPreset())).toThrow(/history.*registered/);
    expect(editor.extensions.getExtension("history")).toBe(history);
    expect(editor.extensions.getExtension("rivto.standard")).toBeUndefined();
    expect(editor.extensions.getExtension("block.default-writing")).toBeUndefined();
    expect(editor.extensions.getExtension("block.separator")).toBeUndefined();
    expect(editor.blockTypes.getDefinition("paragraph")).toBeUndefined();
    expect(editor.extensions.getComponents()).toEqual([]);

    disposeHistory();
    editor.extensions.install(standardPreset());
    expect(editor.extensions.getExtension("history")).toBeDefined();
  } finally {
    editor.destroy();
    await document.destroy();
  }
});
