/** @jest-environment ./jest-browser-environment.mjs */
import { EditorSideRegistry, type EditorSideRendererProps } from "@chulane/rivto-page";
import type { DocumentEditorAPI } from "@chulane/rivto";
import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { ReactEditorApi } from "../../../editor/types";
import { EditorEmbed } from "../../../panels/editor-embed/editor-embed";
import { EditorPanel } from "../../../panels/editor-panel/editor-panel";
import { PageSurface } from "../../../surfaces/page/page-surface";
import { createTestCoreEditor, createTestReactEditor } from "../../../test-utils";
import { getSideBlockPage, prepareSideBlockPage } from "../../side-blocks/side-block-page";
import { SIDE_BLOCK_PAGE_TYPE } from "../../side-blocks/constants";
import { sideBlocksExtension } from "../../side-blocks/side-blocks-extension";
import { editorSidesExtension } from "../editor-sides-extension";
import { createEditorSide, getEditorSide } from "../editor-sides-store";

const jestApi = (import.meta as ImportMeta & { jest: typeof jest }).jest;
const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
const previousEnvironment = environment.IS_REACT_ACT_ENVIRONMENT;
let core: DocumentEditorAPI;
let editor: ReactEditorApi;
let host: HTMLDivElement;
let view: Root;
let registry: EditorSideRegistry;

beforeAll(() => {
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  Object.defineProperty(globalThis, "CSS", { configurable: true, value: { escape: String } });
  globalThis.ResizeObserver = jestApi.fn(() => ({
    observe: jestApi.fn(),
    unobserve: jestApi.fn(),
    disconnect: jestApi.fn(),
  }));
});

beforeEach(async () => {
  core = await createTestCoreEditor();
  ({ editor } = createTestReactEditor({ editor: core }));
  registry = new EditorSideRegistry();
  host = document.createElement("div");
  document.body.append(host);
  view = createRoot(host);
});

afterEach(async () => {
  act(() => view.unmount());
  await editor.destroy();
  await core.destroy();
  host.remove();
});

afterAll(() => {
  environment.IS_REACT_ACT_ENVIRONMENT = previousEnvironment;
});

test("rejects an invalid extension default width before registering a wrapper", () => {
  expect(() => editorSidesExtension({ registry, defaultWidth: 100 })).toThrow(
    /defaultWidth.*CSS pixels/,
  );
});

test("installs on an ordinary Page without preparing the document or remounting its children", async () => {
  const mounted = jestApi.fn();
  editor.extensions.mount(() => {
    useEffect(() => {
      mounted();
    }, []);
    return null;
  });
  const doc = core.getDocument();
  const anchor = core.blocks.insertBlock({ type: "paragraph" });
  const record = createEditorSide(doc, {
    blockAnchorId: anchor.id,
    type: "label",
    data: "Initial",
  });
  registry.register({
    type: "label",
    render: ({ side, update }: EditorSideRendererProps) => (
      <button onClick={() => update("Edited")}>{String(side.data)}</button>
    ),
  });
  editor.extensions.install(editorSidesExtension({ registry }));
  expect(editor.surfaces.getEditorWrappers("edgeless")).toEqual([]);
  expect(editor.blockTypes.getDefinition(SIDE_BLOCK_PAGE_TYPE)).toBeUndefined();
  await act(async () =>
    view.render(
      <EditorPanel editor={editor}>
        <PageSurface />
      </EditorPanel>,
    ),
  );
  const button = host.querySelector<HTMLButtonElement>("[data-side-block-id] button");
  expect(button?.textContent).toBe("Initial");
  act(() => button!.click());
  expect(getEditorSide(doc, record.id)?.data).toBe("Edited");
  expect(mounted).toHaveBeenCalledTimes(1);
});

test("restricts the prepared Page to the selected root's children, including when an embed repeats the same ID", async () => {
  editor.extensions.install(sideBlocksExtension());
  const anchor = core.blocks.insertBlock({ type: "paragraph" });
  const { pageRootId, storageRootId } = prepareSideBlockPage(editor);
  editor.extensions.install(
    editorSidesExtension({ registry, getPageRootId: (doc) => getSideBlockPage(doc)?.pageRootId }),
  );
  await act(async () =>
    view.render(
      <>
        <div id="top">
          <EditorPanel editor={editor}>
            <PageSurface />
          </EditorPanel>
        </div>
        <div id="authored">
          <EditorPanel editor={editor} rootBlockId={pageRootId}>
            <PageSurface />
          </EditorPanel>
        </div>
        <div id="storage">
          <EditorPanel editor={editor} rootBlockId={storageRootId}>
            <PageSurface />
          </EditorPanel>
        </div>
        <div id="embed">
          <EditorEmbed editor={editor} rootBlockId={pageRootId}>
            <PageSurface />
          </EditorEmbed>
        </div>
      </>,
    ),
  );
  expect(host.querySelectorAll("[data-side-layout]")).toHaveLength(1);
  expect(host.querySelector("#authored [data-side-layout]")).not.toBeNull();
  expect(host.querySelectorAll(`[data-block-id="${anchor.id}"]`).length).toBeGreaterThan(1);
  expect(host.querySelector("#embed [data-rivto-page-editor-root]")).not.toBeNull();
});

test("releases the wrapper on disposal and reinstalls it with an unprepared root selector", async () => {
  const extension = editorSidesExtension({
    registry,
    getPageRootId: (doc) => getSideBlockPage(doc)?.pageRootId,
  });
  await act(async () =>
    view.render(
      <EditorPanel editor={editor}>
        <PageSurface />
      </EditorPanel>,
    ),
  );
  expect(host.querySelector("[data-side-layout]")).toBeNull();
  let dispose: () => void;
  act(() => {
    dispose = editor.extensions.install(extension);
  });
  expect(host.querySelectorAll("[data-side-layout]")).toHaveLength(1);
  act(() => dispose());
  expect(host.querySelector("[data-side-layout]")).toBeNull();
  act(() => {
    editor.extensions.install(extension);
  });
  expect(host.querySelectorAll("[data-side-layout]")).toHaveLength(1);
});
