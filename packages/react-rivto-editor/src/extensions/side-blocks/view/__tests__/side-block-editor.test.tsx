/** @jest-environment ./jest-browser-environment.mjs */
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { DocumentEditorAPI } from "@chulane/rivto";
import type { ReactEditorApi } from "../../../../editor/types";
import type { ReactPanelApi } from "../../../../panels/types";
import {
  createTestCoreEditor,
  createTestPanel,
  createTestReactEditor,
  TestPanel,
} from "../../../../test-utils";
import { useReactPanel } from "../../../../hooks";
import { SideBlockEditor } from "../side-block-editor";
const jestApi = (import.meta as ImportMeta & { jest: typeof jest }).jest;

/**
 * Captures the mounted side panel after its effect-created binding is ready.
 *
 * @param props - Probe callback supplied by the test.
 * @param props.capture - Receives the current side panel during rendering.
 * @returns No rendered content after publishing the panel reference.
 */
function PanelProbe({ capture }: { readonly capture: (panel: ReactPanelApi) => void }) {
  capture(useReactPanel());
  return null;
}

/**
 * Verifies that an absent element root exposes and mutates no document elements.
 *
 * @param panel - Mounted Page-only side panel.
 * @param legalElementId - Valid document element that must stay outside the panel.
 * @returns After all scoped operations have been checked synchronously.
 */
function expectAbsentElementScope(panel: ReactPanelApi, legalElementId: string): void {
  expect(panel.rootElementId).toBe("");
  expect(panel.elements.getRootIds()).toEqual([]);
  expect(panel.elements.getElementNodes()).toEqual([]);
  expect(panel.elements.getElementNode(legalElementId)).toBeUndefined();
  expect(() =>
    panel.elements.insertElement({
      type: "rectangle",
      frame: { x: 0, y: 0, width: 10, height: 10 },
      zIndex: 0,
    }),
  ).toThrow("Root element  not found");
  expect(() => panel.elements.updateElement(legalElementId, { zIndex: 1 })).toThrow(
    "Root element  not found",
  );
  expect(() => panel.elements.moveElements([legalElementId], { parentId: null })).toThrow(
    "Root element  not found",
  );
  expect(() => panel.elements.removeElement(legalElementId)).toThrow("Root element  not found");
}

/**
 * Confirms that ordinary panel roots and persisted IDs retain their existing meaning.
 *
 * @param core - Document editor used to validate persisted element IDs.
 * @param editor - React runtime used to open ordinary panels.
 * @param legalElementId - Valid document-root element visible to ordinary panels.
 * @returns After the unchanged full-document scopes and ID validation are checked.
 */
function expectExistingElementConventions(
  core: DocumentEditorAPI,
  editor: ReactEditorApi,
  legalElementId: string,
): void {
  const nullScope = createTestPanel(editor, { rootElementId: null });
  const omittedScope = createTestPanel(editor);
  expect(nullScope.elements.getElementNode(legalElementId)?.id).toBe(legalElementId);
  expect(omittedScope.elements.getElementNode(legalElementId)?.id).toBe(legalElementId);
  expect(() =>
    core.elements.insertElement({
      id: "",
      type: "rectangle",
      frame: { x: 0, y: 0, width: 10, height: 10 },
      zIndex: 0,
    }),
  ).toThrow("Element ID is required");
}

test("keeps Page-only side editors outside every element scope", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const core = await createTestCoreEditor();
  const host = createTestReactEditor({ editor: core });
  const sideRoot = core.blocks.insertBlock({
    type: "paragraph",
    children: [{ type: "paragraph", content: "Side note" }],
  });
  const legalElement = core.elements.insertElement({
    id: "legal-element",
    type: "rectangle",
    frame: { x: 0, y: 0, width: 10, height: 10 },
    zIndex: 0,
  });
  const maintain = jestApi.spyOn(host.editor.blockElements, "maintainBlockCards");
  await Promise.resolve();
  const elementsBeforeSideMount = core.elements.getElementNodes();
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  let sidePanel: ReactPanelApi | undefined;
  try {
    await act(async () => {
      root.render(
        <TestPanel panel={host}>
          <SideBlockEditor rootBlockId={sideRoot.id}>
            <PanelProbe capture={(panel) => (sidePanel = panel)} />
          </SideBlockEditor>
        </TestPanel>,
      );
    });

    if (!sidePanel) {
      throw new Error("Side panel did not finish loading");
    }
    expect(maintain).toHaveBeenCalledWith(sideRoot.id, "");
    expectAbsentElementScope(sidePanel, legalElement.id);
    expect(core.elements.getElementNodes()).toBe(elementsBeforeSideMount);
    expect(core.elements.getElementNode(legalElement.id)?.zIndex).toBe(0);
    expectExistingElementConventions(core, host.editor, legalElement.id);
  } finally {
    act(() => root.unmount());
    await host.editor.destroy();
    await core.destroy();
    container.remove();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});
