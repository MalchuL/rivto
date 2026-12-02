import { createTestCoreEditor, createTestReactEditor } from "../../test-utils";
import { registerPageDrag } from "./register";

const jestApi = (import.meta as ImportMeta & { jest: typeof jest }).jest;

it.each(["", "   "])("rejects the blank document identity %p at installation", async (identity) => {
  const core = await createTestCoreEditor();
  const panel = createTestReactEditor({ editor: core });
  const register = jestApi.spyOn(panel.editor.surfaces, "registerEditorWrapper");
  try {
    expect(() => registerPageDrag(panel.editor, { documentIdentity: identity })).toThrow(TypeError);
    expect(register).not.toHaveBeenCalled();
    registerPageDrag(panel.editor, {});
    registerPageDrag(panel.editor, { documentIdentity: "page-1" });
    expect(register).toHaveBeenCalledTimes(2);
  } finally {
    panel.editor.destroy();
    core.destroy();
  }
});

it("rejects a non-function external drop handler at installation", async () => {
  const core = await createTestCoreEditor();
  const panel = createTestReactEditor({ editor: core });
  const register = jestApi.spyOn(panel.editor.surfaces, "registerEditorWrapper");
  try {
    expect(() =>
      registerPageDrag(panel.editor, {
        onExternalDrop: "attach" as unknown as () => boolean,
      }),
    ).toThrow(TypeError);
    expect(register).not.toHaveBeenCalled();
    registerPageDrag(panel.editor, { onExternalDrop: () => false });
    expect(register).toHaveBeenCalledTimes(1);
  } finally {
    panel.editor.destroy();
    core.destroy();
  }
});
