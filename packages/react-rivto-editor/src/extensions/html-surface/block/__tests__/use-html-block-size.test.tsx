/** @jest-environment ./jest-browser-environment.mjs */
import { BlockEditorScope } from "@chulane/rivto-page";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { createTestCoreEditor, createTestReactEditor } from "../../../../test-utils";
import { useHtmlBlockSize } from "../use-html-block-size";

test("HTML size updates only its field and skips reports with equal dimensions", async () => {
  const core = await createTestCoreEditor();
  const panel = createTestReactEditor({ editor: core });
  const { id } = core.blocks.insertBlock({ type: "paragraph" });
  const { viewState } = panel.page;
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  let result!: ReturnType<typeof useHtmlBlockSize>;
  /**
   * Captures the size and setter exposed by the hook in a real block editor scope.
   *
   * @returns No rendered content.
   */
  function Probe() {
    result = useHtmlBlockSize(id);
    return null;
  }
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  try {
    viewState.set(id, { other: "retained", htmlFrameSize: { width: "300", height: 20 } });
    act(() =>
      root.render(
        <BlockEditorScope editor={panel.page} root={null}>
          <Probe />
        </BlockEditorScope>,
      ),
    );
    expect(result[0]).toBeUndefined();
    const [, setSize] = result;
    act(() => {
      setSize({ width: 300, height: 20 });
      setSize((size) => size && { ...size, width: size.width + 10 });
    });
    expect(result[0]).toEqual({ width: 310, height: 20 });
    const before = viewState.get(id);
    act(() => setSize({ width: 310, height: 20 }));
    expect(viewState.get(id)).toBe(before);
    act(() => setSize((size) => (size?.width === 310 ? undefined : size)));
    expect(result[0]).toBeUndefined();
    expect(viewState.get(id)).toEqual({ other: "retained" });
  } finally {
    act(() => root.unmount());
    panel.editor.destroy();
    await core.destroy();
    host.remove();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});
