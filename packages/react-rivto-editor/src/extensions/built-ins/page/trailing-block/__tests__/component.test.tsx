/** @jest-environment ./jest-browser-environment.mjs */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { useEditorRoot } from "../../../../../hooks/editor/use-editor-root";
import { EditorPanel } from "../../../../../panels/editor-panel/editor-panel";
import { createTestCoreEditor, createTestReactEditor } from "../../../../../test-utils";
import { TrailingBlock } from "../component";

/**
 * Places the embedded slot before the host's wrapped footer in DOM order.
 *
 * @returns A registered host root with one local Page add control.
 */
function WrappedFooter() {
  const { ref } = useEditorRoot();
  return (
    <section ref={ref}>
      <article data-rivto-panel>
        <div data-page-end-slot />
      </article>
      <footer>
        <div data-page-end-slot />
      </footer>
      <TrailingBlock count={1} />
    </section>
  );
}

test("mounts the Page add control in a wrapped local slot, skipping the embedded panel", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const core = await createTestCoreEditor();
  const panel = createTestReactEditor({ editor: core });
  const surface = document.createElement("div");
  const root = createRoot(surface);
  try {
    await act(async () => {
      root.render(
        <EditorPanel editor={panel.editor}>
          <WrappedFooter />
        </EditorPanel>,
      );
    });
    expect(surface.querySelector("footer button")?.getAttribute("aria-label")).toBe("Add block");
    expect(surface.querySelector("article button")).toBeNull();
  } finally {
    act(() => root.unmount());
    await panel.editor.destroy();
    await core.destroy();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});
