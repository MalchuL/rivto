/** @jest-environment ./jest-browser-environment.mjs */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { createTestCoreEditor, createTestReactEditor, TestPanel } from "../../../../test-utils";
import { PageVirtualizationContext } from "../../../../surfaces/page/page-virtualization-context";
import { SideBlockContent } from "../side-block-content";
import { SideBlockEditor } from "../side-block-editor";

test("shares Page rendering without document chrome, navigation, or trailing controls", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  const previousScrollTo = window.scrollTo;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  window.scrollTo = () => {};
  const core = await createTestCoreEditor();
  const rootBlock = core.blocks.insertBlock({
    type: "paragraph",
    children: [{ type: "paragraph", content: "Side note" }],
  });
  const host = createTestReactEditor({ editor: core });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => {
      root.render(
        <TestPanel panel={host}>
          <PageVirtualizationContext.Provider value={{ threshold: true, overscan: 2 }}>
            <SideBlockEditor rootBlockId={rootBlock.id}>
              <SideBlockContent />
            </SideBlockEditor>
          </PageVirtualizationContext.Provider>
        </TestPanel>,
      );
    });

    const surface = container.querySelector<HTMLElement>(".rivto-side-block-content");
    expect(surface).not.toBeNull();
    expect(surface?.getAttribute("role")).toBe("region");
    expect(surface?.getAttribute("aria-label")).toBe("Block editor");
    expect(surface?.classList.contains("page-surface")).toBe(false);
    expect(surface?.hasAttribute("data-rivto-page-editor-root")).toBe(false);
    expect(surface?.querySelector("[data-page-end-slot]")).toBeNull();
    expect(surface?.querySelector('[data-virtualized="true"]')).not.toBeNull();
    expect(surface?.querySelector("[data-side-block-card]")).not.toBeNull();
  } finally {
    act(() => root.unmount());
    await host.editor.destroy();
    await core.destroy();
    container.remove();
    window.scrollTo = previousScrollTo;
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});
