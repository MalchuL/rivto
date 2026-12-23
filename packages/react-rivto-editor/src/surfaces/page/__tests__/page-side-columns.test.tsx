/** @jest-environment ./jest-browser-environment.mjs */
/** Opt-in side columns in the actual panel, surface and block editor tree. */
import type { DocumentEditorAPI } from "@chulane/rivto";
import type { SideColumnBridge } from "@chulane/rivto-page";
import { act, type ReactNode, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createReactEditor } from "../../../editor/react-editor";
import type { ReactEditorApi } from "../../../editor/types";
import { useReactPanel } from "../../../hooks/editor/use-react-panel";
import { EditorEmbed } from "../../../panels/editor-embed/editor-embed";
import { EditorPanel } from "../../../panels/editor-panel/editor-panel";
import { createTestCoreEditor } from "../../../test-utils";
import { PageSurface } from "../page-surface";

const jestApi = (import.meta as ImportMeta & { jest: typeof jest }).jest;
const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
const previousActEnvironment = environment.IS_REACT_ACT_ENVIRONMENT;
const originalResizeObserver = globalThis.ResizeObserver;
const originalScrollTo = window.scrollTo;
let core: DocumentEditorAPI;
let editor: ReactEditorApi;
let host: HTMLDivElement;
let reactRoot: Root;

beforeAll(() => {
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  // jsdom lacks the browser APIs used by the layout observer and the virtualizer.
  window.scrollTo = jestApi.fn();
  globalThis.ResizeObserver = jestApi.fn(() => ({
    observe: jestApi.fn(),
    unobserve: jestApi.fn(),
    disconnect: jestApi.fn(),
  }));
});

afterAll(() => {
  globalThis.ResizeObserver = originalResizeObserver;
  window.scrollTo = originalScrollTo;
  environment.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
});

beforeEach(async () => {
  core = await createTestCoreEditor();
  core.blocks.insertBlock({ id: "anchor", type: "paragraph", content: "Paragraph" });
  editor = createReactEditor({ editor: core });
  host = document.createElement("div");
  document.body.append(host);
  reactRoot = createRoot(host);
});

afterEach(async () => {
  act(() => reactRoot.unmount());
  await editor.destroy();
  await core.destroy();
  host.remove();
});

/**
 * Replaces the presentation inside one mounted panel.
 *
 * @param children - Surface to show, or null to detach it while retaining the panel.
 * @param active - Whether the panel can receive input. Defaults to true.
 * @returns Commits the panel and its surface effects before the next assertion.
 */
function renderPanel(children: ReactNode, active = true): void {
  act(() => {
    reactRoot.render(
      <EditorPanel editor={editor} active={active}>
        {children}
      </EditorPanel>,
    );
  });
}

test("keeps the editor as the direct root when side columns are omitted or disabled", () => {
  renderPanel(<PageSurface />);
  const root = host.querySelector("[data-rivto-block-editor]");
  expect(host.querySelectorAll("[data-rivto-block-editor]")).toHaveLength(1);
  expect(root).toBe(host.firstElementChild);
  const panel = editor.panels.getDefault()!;
  expect(panel.getRoot()).toBe(root);
  panel.sideColumns.addColumn("comments").append("anchor", "Hidden");
  renderPanel(<PageSurface sideColumns={false} />);
  expect(host.firstElementChild).toBe(root);
  expect(host.querySelector("[data-side-layout]")).toBeNull();
  expect(host.textContent).not.toContain("Hidden");
});

test("keeps the editor mounted when adding a note and restores the note on remount", () => {
  renderPanel(<PageSurface sideColumns />);
  const panel = editor.panels.getDefault()!;
  const root = panel.getRoot()!;
  expect(root.matches("[data-rivto-block-editor]")).toBe(true);
  expect(root.querySelector("[data-page-end-slot]")).not.toBeNull();
  act(() => {
    panel.sideColumns.addColumn("comments").append("anchor", <input defaultValue="Note" />);
  });
  const note = host.querySelector<HTMLElement>("[data-side-item-id]")!;
  expect(note.style.visibility).toBe("visible");
  expect(root.contains(note)).toBe(false);
  expect(panel.getRoot()).toBe(root);
  expect(host.querySelectorAll("[data-rivto-block-editor]")).toHaveLength(1);
  renderPanel(null);
  expect(panel.getRoot()).toBeNull();
  expect(host.querySelector("[data-side-layout]")).toBeNull();
  renderPanel(<PageSurface sideColumns />);
  expect(editor.panels.getDefault()).toBe(panel);
  expect(host.querySelector("input")?.value).toBe("Note");
});

test("switches the bridge without replacing the editor and suspends the custom controls", () => {
  const bridge: SideColumnBridge = {
    /**
     * Groups the comments beside the editor.
     *
     * @param props - Placement options and children from the column renderer.
     * @param props.children - Comment buttons supplied by the bridge.
     * @returns A sidebar outside the registered editor root.
     */
    Column: ({ children }) => <aside>{children}</aside>,
    /**
     * Exposes a side item's text in a focusable control.
     *
     * @param props - The renderer's chosen item.
     * @param props.item - Note whose content labels the button.
     * @returns A button inside the custom column.
     */
    Item: ({ item }) => <button>{item.content}</button>,
  };
  renderPanel(<PageSurface sideColumns />);
  const panel = editor.panels.getDefault()!;
  const root = panel.getRoot();
  act(() => {
    panel.sideColumns.addColumn("comments").append("anchor", "Reply");
  });
  renderPanel(<PageSurface sideColumns={bridge} />);
  const button = host.querySelector("aside button")!;
  expect(button.textContent).toBe("Reply");
  expect(panel.getRoot()).toBe(root);
  renderPanel(<PageSurface sideColumns={bridge} />, false);
  expect(button.closest("[inert]")).not.toBeNull();
  renderPanel(<PageSurface sideColumns={bridge} />);
  expect(host.querySelector("aside button")).toBe(button);
  expect(button.closest("[inert]")).toBeNull();
});

/**
 * Registers one note per panel for the same document block.
 *
 * Each mounted extension releases only its own panel's column.
 *
 * @returns Null because PageSurface renders the note.
 */
function Comments() {
  const { sideColumns, rootBlockId } = useReactPanel();
  useEffect(() => {
    const column = sideColumns.addColumn("comments");
    column.append("anchor", rootBlockId ? "Embedded note" : "Outer note");
    return () => {
      sideColumns.removeColumn(column);
    };
  }, [sideColumns, rootBlockId]);
  return null;
}

test("keeps the same column ID independent in a Page and its virtualized embed", () => {
  editor.extensions.mount(Comments);
  renderPanel(
    <>
      <PageSurface sideColumns />
      <EditorEmbed editor={editor} rootBlockId="anchor" virtualizePageThreshold>
        <PageSurface sideColumns />
      </EditorEmbed>
    </>,
  );
  expect(host.querySelectorAll('[data-virtualized="true"]')).toHaveLength(1);
  const notes = host.querySelectorAll<HTMLElement>("[data-side-item-id]");
  expect(Array.from(notes, (note) => note.textContent)).toEqual(["Outer note", "Embedded note"]);
  expect(Array.from(notes, (note) => note.style.visibility)).toEqual(["visible", "visible"]);
});
