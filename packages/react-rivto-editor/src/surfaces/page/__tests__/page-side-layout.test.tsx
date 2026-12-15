/** @jest-environment ./jest-browser-environment.mjs */
import { SideColumn } from "@chulane/rivto-page";
import { useSideColumns } from "../../../extensions/side-blocks/hooks/use-side-columns";
import { useReactPanel } from "../../../hooks";
import type { DocumentEditorAPI } from "@chulane/rivto";
import { act, useEffect, StrictMode, useLayoutEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { ReactEditorApi } from "../../../editor/types";
import { EditorEmbed } from "../../../panels/editor-embed/editor-embed";
import { EditorPanel } from "../../../panels/editor-panel/editor-panel";
import { SurfaceBoundary } from "../../surface";
import { PageSurface } from "../page-surface";
import { createTestCoreEditor, createTestReactEditor } from "../../../test-utils";

const jestApi = (import.meta as ImportMeta & { jest: typeof jest }).jest;
const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
const previousEnvironment = environment.IS_REACT_ACT_ENVIRONMENT;
let core: DocumentEditorAPI;
let editor: ReactEditorApi;
let host: HTMLDivElement;
let view: Root;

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

test("installs on an ordinary Page without preparing the document or remounting its children", async () => {
  const mounted = jestApi.fn();
  editor.extensions.mount(() => {
    useEffect(() => {
      mounted();
    }, []);
    return null;
  });
  const anchor = core.blocks.insertBlock({ type: "paragraph" });
  const click = jestApi.fn();
  editor.extensions.mount(() => {
    const panel = useReactPanel();
    useEffect(() => {
      const layout = panel.sideLayout;
      if (!layout) {
        return;
      }
      const column = layout.addColumn({});
      column.append(anchor.id, <button onClick={click}>Initial</button>);
      return () => {
        layout.removeColumn(column);
      };
    }, [panel]);
    return null;
  }, "afterSurface");
  expect(editor.surfaces.getEditorWrappers("edgeless")).toEqual([]);
  await act(async () =>
    view.render(
      <EditorPanel editor={editor}>
        <PageSurface sideLayout={{}} />
      </EditorPanel>,
    ),
  );
  const button = host.querySelector<HTMLButtonElement>(".rivto-side-layout-layer button");
  expect(button?.textContent).toBe("Initial");
  act(() => button!.click());
  expect(click).toHaveBeenCalledTimes(1);
  expect(mounted).toHaveBeenCalledTimes(1);
});

test("restricts the prepared Page to the selected root's children, including when an embed repeats the same ID", async () => {
  const pageRootId = core.blocks.insertBlock({ type: "paragraph" }).id;
  const storageRootId = core.blocks.insertBlock({ type: "paragraph" }).id;
  const anchor = core.blocks.insertBlock({ type: "paragraph" }, { parentId: pageRootId });
  await act(async () =>
    view.render(
      <>
        <div id="top">
          <EditorPanel editor={editor}>
            <PageSurface sideLayout={{ rootBlockId: pageRootId }} />
          </EditorPanel>
        </div>
        <div id="authored">
          <EditorPanel editor={editor} rootBlockId={pageRootId}>
            <PageSurface sideLayout={{ rootBlockId: pageRootId }} />
          </EditorPanel>
        </div>
        <div id="storage">
          <EditorPanel editor={editor} rootBlockId={storageRootId}>
            <PageSurface sideLayout={{ rootBlockId: pageRootId }} />
          </EditorPanel>
        </div>
        <div id="embed">
          <EditorEmbed editor={editor} rootBlockId={pageRootId}>
            <PageSurface sideLayout={{ rootBlockId: pageRootId }} />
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

test("publishes the live controller before child effects and clears it on strict cleanup", async () => {
  const seen = new Set<NonNullable<ReturnType<typeof useReactPanel>["sideLayout"]>>();
  let panel: ReturnType<typeof useReactPanel> | undefined;
  editor.extensions.mount(() => {
    const current = useReactPanel();
    useLayoutEffect(() => {
      const layout = current.sideLayout;
      panel = current;
      if (layout) {
        seen.add(layout);
        const column = layout.addColumn({ id: "test" });
        return () => {
          layout.removeColumn(column);
        };
      }
    }, [current]);
    return null;
  }, "afterSurface");
  const renderPage = (generateId: () => string) =>
    view.render(
      <StrictMode>
        <EditorPanel editor={editor}>
          <PageSurface sideLayout={{ generateId }} />
        </EditorPanel>
      </StrictMode>,
    );
  const first = () => "first";
  await act(async () => renderPage(first));
  const initial = panel!.sideLayout!;
  expect(seen).toEqual(new Set([initial]));
  await act(async () => renderPage(first));
  expect(panel!.sideLayout).toBe(initial);
  await act(async () => renderPage(() => "second"));
  expect(seen).toEqual(new Set([initial, panel!.sideLayout]));
  expect(panel!.sideLayout).not.toBe(initial);
  expect(panel!.sideLayout?.getColumn("test")).toBeDefined();
  expect(() => initial.addColumn({})).toThrow();
  await act(async () => view.render(null));
  expect(panel!.sideLayout).toBeUndefined();
});

test("gives concurrent Pages independent column lifetimes and skips an embedding", async () => {
  const layouts = new Set<NonNullable<ReturnType<typeof useReactPanel>["sideLayout"]>>();
  editor.extensions.mount(() => {
    const panel = useReactPanel();
    useEffect(() => {
      const layout = panel.sideLayout;
      if (!layout) {
        return;
      }
      layouts.add(layout);
      const column = layout.addColumn({});
      column.append(anchor.id, "Visible");
      return () => {
        layouts.delete(layout);
        layout.removeColumn(column);
      };
    }, [panel]);
    return null;
  }, "afterSurface");
  const anchor = core.blocks.insertBlock({ type: "paragraph" });
  await act(async () =>
    view.render(
      <>
        <EditorPanel editor={editor}>
          <PageSurface sideLayout={{}} />
        </EditorPanel>
        <EditorPanel editor={editor}>
          <PageSurface sideLayout={{}} />
        </EditorPanel>
        <EditorEmbed editor={editor} rootBlockId={anchor.id}>
          <PageSurface sideLayout={{}} />
        </EditorEmbed>
      </>,
    ),
  );
  expect(layouts.size).toBe(2);
  expect(host.querySelectorAll(".rivto-side-block")).toHaveLength(2);
  await act(async () => view.render(null));
  expect(layouts.size).toBe(0);
});

test("surface effects see only the live Page layout after a presentation change", async () => {
  const seen: boolean[] = [];
  const columns = { discussion: () => <SideColumn /> };
  editor.extensions.mount(() => {
    const panel = useReactPanel();
    useSideColumns(columns);
    useLayoutEffect(() => {
      const { sideLayout } = panel;
      seen.push(!!sideLayout);
      if (sideLayout) {
        const column = sideLayout.getColumn("discussion")!;
        column.append(anchor.id, "Discussion");
      }
    }, [panel]);
    return null;
  }, "afterSurface");
  const anchor = core.blocks.insertBlock({ type: "paragraph" });
  const renderSurface = (page: boolean) =>
    view.render(
      <EditorPanel editor={editor}>
        {page ? (
          <PageSurface sideLayout={{}} />
        ) : (
          <SurfaceBoundary type="edgeless">
            <div />
          </SurfaceBoundary>
        )}
      </EditorPanel>,
    );
  await act(async () => renderSurface(true));
  expect(host.querySelectorAll(".rivto-side-block")).toHaveLength(1);
  await act(async () => renderSurface(false));
  expect(host.querySelector("[data-side-layout]")).toBeNull();
  await act(async () => renderSurface(true));
  expect(host.querySelectorAll(".rivto-side-block")).toHaveLength(1);
  expect(seen).toEqual([true, false, true]);
});
