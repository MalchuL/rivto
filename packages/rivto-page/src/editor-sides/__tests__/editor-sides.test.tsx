import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  BlockEditor,
  BlockEditorController,
  EditorSides,
  useSideNode,
  type SideNodeStore,
  SideLayoutController,
} from "../../index";
import { TestBlockEditorAdapter } from "../../test-utils/test-block-editor-adapter";

const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
const previousEnvironment = environment.IS_REACT_ACT_ENVIRONMENT;
const disconnect = jest.fn();
const unobserve = jest.fn();

beforeAll(() => {
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  Object.defineProperty(globalThis, "CSS", { configurable: true, value: { escape: String } });
  globalThis.ResizeObserver = jest.fn(() => ({ observe: jest.fn(), unobserve, disconnect }));
});

afterAll(() => {
  environment.IS_REACT_ACT_ENVIRONMENT = previousEnvironment;
});

afterEach(() => {
  jest.restoreAllMocks();
});

/**
 * Waits for the layout frame after a DOM mutation or explicit viewport resize.
 *
 * @returns Resolves after the resulting React position update has committed.
 */
async function measure() {
  await act(async () => {
    window.dispatchEvent(new Event("resize"));
    await new Promise(requestAnimationFrame);
  });
}

/**
 * Simulates the native border box for one measured element in jsdom.
 *
 * @param element - Mounted row or side item.
 * @param left - Viewport left position in CSS pixels.
 * @param top - Viewport top position in CSS pixels.
 * @param width - Border-box width in CSS pixels.
 * @param height - Border-box height in CSS pixels.
 * @returns Future geometry reads from this element use the supplied rectangle.
 */
function mockBounds(
  element: HTMLElement,
  left: number,
  top: number,
  width: number,
  height: number,
) {
  jest.spyOn(element, "getBoundingClientRect").mockReturnValue({
    x: left,
    y: top,
    left,
    top,
    width,
    height,
    bottom: top + height,
    right: left + width,
    toJSON: jest.fn(),
  });
  Object.defineProperty(element, "offsetWidth", { configurable: true, value: width });
}

/**
 * Supplies stable host snapshots, one visible anchor and independent per-node subscriptions.
 *
 * @param count - Number of stored nodes including the one with a mounted anchor.
 * @returns A host store, record snapshots, subscription map and mutation spies.
 */
function createNoteStore(count: number) {
  const nodes = new Map([
    ["note", { id: "note", type: "note", width: 200, data: { text: "First" } }],
  ]);
  for (let index = 1; index < count; index++) {
    const id = `other-${index}`;
    nodes.set(id, { id, type: "note", width: 200, data: { text: "Another" } });
  }
  const listeners = new Map<string, () => void>();
  const onUpdateData = jest.fn();
  const onUpdateWidth = jest.fn();
  const onRemove = jest.fn();
  const store: SideNodeStore = {
    getColumn: () => ({
      blocks: new Map([...nodes].map(([id, node]) => [id === "note" ? "shared" : id, [node]])),
    }),
    subscribeColumn: () => () => {},
    getNode: (id) => nodes.get(id),
    subscribeNode: (id, listener) => {
      listeners.set(id, listener);
      return () => listeners.delete(id);
    },
    insert: jest.fn(),
    clear: jest.fn(),
    setColumnWidth: jest.fn(),
    setData: onUpdateData,
    remove: onRemove,
    setNodeWidth: onUpdateWidth,
  };
  return { store, nodes, listeners, onUpdateData, onUpdateWidth, onRemove };
}

/**
 * Prepares controlled card content and host-owned callbacks for one column.
 *
 * @param count - Total mounted items, including those with currently invisible anchors.
 * @returns One layout with a resizable note, its column, and mutation spies.
 */
function createContent(count: number) {
  const { store, ...observed } = createNoteStore(count);
  const renders = jest.fn();
  const layout = new SideLayoutController({ store });
  const column = layout.addColumn({ id: "notes", position: "right", width: 200, resize: "item" });
  column.register({
    type: "note",
    resizable: true,
    render: ({ id }) => {
      renders(id);
      const { node, operations } = useSideNode<{ text: string }>(id);
      return (
        <div data-side-block-card>
          {node?.data.text}
          <button onClick={() => operations.setData("text", "Edited")}>Edit</button>
          <button onClick={() => operations.remove()}>Remove</button>
        </div>
      );
    },
  });
  return { layout, column, renders, ...observed };
}

/**
 * Mounts two standalone Page editors with the same block identity, nested foreign occurrence first.
 *
 * @param count - Number of registered items with one currently visible anchor.
 * @returns The mounted occurrence, adapter, mutation spies, and teardown for both controllers.
 */
function mountSides(count = 1) {
  const adapter = new TestBlockEditorAdapter();
  adapter.setNode("foreign", { type: "embed" });
  adapter.setNode("shared");
  adapter.setBlockIds(["foreign", "shared"]);
  const editor = new BlockEditorController({ adapter });
  const nestedAdapter = new TestBlockEditorAdapter();
  nestedAdapter.setNode("shared");
  nestedAdapter.setBlockIds(["shared"]);
  const nested = new BlockEditorController({ adapter: nestedAdapter });
  editor.renderers.register("embed", { content: () => <BlockEditor editor={nested} /> });
  const content = createContent(count);
  const host = document.createElement("div");
  document.body.append(host);
  const view = createRoot(host);
  /**
   * Passes the current occurrence ref through the public composition API.
   *
   * @returns One wrapped Page and its model-independent side renderers.
   */
  function Fixture() {
    const [root, setRoot] = useState<HTMLDivElement | null>(null);
    return (
      <EditorSides root={root} controller={content.layout}>
        <BlockEditor editor={editor} ref={setRoot} />
      </EditorSides>
    );
  }
  act(() => view.render(<Fixture />));
  const root = host.querySelector<HTMLElement>("[data-rivto-block-editor]")!;
  const item = host.querySelector<HTMLElement>("[data-side-block-id]")!;
  const unmount = () => {
    act(() => view.unmount());
    content.layout.destroy();
    nested.destroy();
    editor.destroy();
    host.remove();
  };
  return {
    adapter,
    host,
    root,
    item,
    ...content,
    unmount,
  };
}

test.each([1, 2])(
  "uses only the mounted occurrence, including after virtual remount (%i anchors)",
  async (count) => {
    const { adapter, host, root, item, unmount } = mountSides(count);
    const query = jest.spyOn(root, "querySelectorAll");
    const blocks = root.querySelectorAll<HTMLElement>('[data-block-id="shared"]');
    expect(blocks).toHaveLength(2);
    const [foreign, own] = Array.from(blocks);
    mockBounds(foreign!, 0, 900, 600, 20);
    mockBounds(own!.querySelector<HTMLElement>(".rivto-block-row")!, 0, 100, 600, 20);
    mockBounds(own!, 0, 100, 600, 20);
    mockBounds(item, 620, 0, 200, 80);
    const boundary = host.querySelector<HTMLElement>("[data-side-layout]")!;
    try {
      await measure();
      expect(item.style.top).toBe("70px");
      expect(own!.style.marginTop).toBe("30px");
      expect(foreign!.style.marginTop).toBe("");
      expect(boundary.style.minHeight).toBe("150px");
      expect(item.querySelector("[data-side-block-connector] path")).toBeTruthy();
      act(() => adapter.setBlockIds(["foreign"]));
      query.mockClear();
      await measure();
      expect(query).toHaveBeenCalledWith(
        count > 1 ? "[data-block-id]" : '[data-block-id="shared"]',
      );
      expect(item.style.visibility).toBe("hidden");
      expect(own!.style.marginTop).toBe("");
      expect(unobserve).toHaveBeenCalledWith(own);
      expect(boundary.style.minHeight).toBe("");

      act(() => adapter.setBlockIds(["foreign", "shared"]));
      const replacement = root.querySelectorAll<HTMLElement>('[data-block-id="shared"]')[1]!;
      replacement.style.setProperty("margin-top", "5px", "important");
      mockBounds(replacement.querySelector<HTMLElement>(".rivto-block-row")!, 0, 200, 600, 20);
      mockBounds(replacement, 0, 200, 600, 20);
      await measure();
      expect(item.style.visibility).toBe("visible");
      expect(item.style.top).toBe("170px");
      expect(replacement.style.marginTop).toBe("35px");
      unmount();
      expect(replacement.style.marginTop).toBe("5px");
      expect(replacement.style.getPropertyPriority("margin-top")).toBe("important");
      expect(boundary.style.minHeight).toBe("");
      expect(disconnect).toHaveBeenCalled();
    } finally {
      if (host.isConnected) {
        unmount();
      }
    }
  },
);

test("delegates side edits and bounded resize commits while pointer preview stays local", async () => {
  const { item, onUpdateData, onUpdateWidth, onRemove, unmount } = mountSides();
  try {
    mockBounds(item, window.innerWidth - 240, 0, 200, 80);
    await measure();
    const [edit, remove] = item.querySelectorAll("button");
    edit!.click();
    remove!.click();
    expect(onUpdateData).toHaveBeenCalledWith("note", "text", "Edited");
    expect(onRemove).toHaveBeenCalledWith("note");
    const handle = item.querySelector<HTMLElement>('[role="separator"]')!;
    expect(handle.getAttribute("aria-valuemax")).toBe("240");
    handle.setPointerCapture = jest.fn();
    handle.hasPointerCapture = jest.fn(() => true);
    handle.releasePointerCapture = jest.fn();
    const pointer = (type: string, clientX: number) => {
      const event = new MouseEvent(type, { clientX, bubbles: true });
      Object.defineProperty(event, "pointerId", { value: 1 });
      handle.dispatchEvent(event);
    };
    pointer("pointerdown", 10);
    pointer("pointermove", 300);
    expect(item.style.getPropertyValue("--rivto-side-block-resize-width")).toBe("240px");
    expect(onUpdateWidth).not.toHaveBeenCalled();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(item.style.getPropertyValue("--rivto-side-block-resize-width")).toBe("");
    expect(onUpdateWidth).not.toHaveBeenCalled();
    pointer("pointerdown", 10);
    pointer("pointerup", 100);
    expect(onUpdateWidth.mock.calls).toEqual([["note", 240]]);
    handle.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    expect(onUpdateWidth.mock.calls).toEqual([
      ["note", 240],
      ["note", 190],
    ]);
  } finally {
    unmount();
  }
});

test("ordinary React nodes keep focus and have no resize controls when their list changes", async () => {
  const { host, item, column, unmount } = mountSides();
  try {
    let inputId = "";
    act(() => {
      inputId = column.append("shared", <input defaultValue="Keep" />);
    });
    const input = host.querySelector("input")!;
    input.focus();
    input.value = "Edited";
    act(() => {
      column.prepend("shared", <div>New first item</div>);
    });
    await measure();
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe("Edited");
    expect(host.querySelectorAll('[role="separator"]')).toHaveLength(1);
    expect(item.style.getPropertyValue("--rivto-side-block-preferred-width")).toBe("200px");
    expect(input.parentElement!.style.getPropertyValue("--rivto-side-block-preferred-width")).toBe(
      "",
    );
    act(() => {
      column.remove(inputId);
    });
    expect(input.isConnected).toBe(false);
  } finally {
    unmount();
  }
});

test("centers percentage content without applying an individual resize preference", async () => {
  const { layout, host, unmount } = mountSides();
  try {
    let center: ReturnType<typeof layout.addColumn>;
    act(() => {
      center = layout.addColumn({
        position: "center",
        offset: -14,
        width: "75%",
        resize: "column",
      });
      center.append("shared", "Center");
    });
    await measure();
    const item = host.querySelector<HTMLElement>('[data-side-block-placement="center"]')!;
    expect(item.dataset.sideBlockPlacement).toBe("center");
    expect(item.style.getPropertyValue("--rivto-side-block-offset")).toBe("-14px");
    expect(item.style.getPropertyValue("--rivto-side-block-width")).toBe("75%");
    expect(item.style.getPropertyValue("--rivto-side-block-preferred-width")).toBe("");
    expect(item.querySelector('[role="separator"]')).toBeNull();
    expect(item.querySelector("[data-side-block-connector]")).toBeNull();
    act(() => {
      layout.removeColumn(center);
    });
    expect(item.isConnected).toBe(false);
  } finally {
    unmount();
  }
});

test.each([
  [100, 120],
  [360, 360],
  [1050, 960],
])(
  "applies the handle's width limits to resizable content with %i available pixels",
  async (available, maximum) => {
    const { item, unmount } = mountSides();
    try {
      mockBounds(item, window.innerWidth - available, 0, 200, 80);
      await measure();
      expect(item.style.getPropertyValue("--rivto-side-block-resize-min")).toBe("120px");
      expect(item.style.getPropertyValue("--rivto-side-block-resize-max")).toBe(`${maximum}px`);
      expect(item.querySelector('[role="separator"]')?.getAttribute("aria-valuemax")).toBe(
        String(maximum),
      );
    } finally {
      unmount();
    }
  },
);

test.each([2, 200])(
  "updates one record out of %i without refreshing the layout or rendering other registered nodes",
  (count) => {
    const { item, layout, column, nodes, listeners, renders, unmount } = mountSides(count);
    try {
      const snapshot = layout.snapshot;
      expect(listeners.size).toBe(count);
      renders.mockClear();
      nodes.set("note", { ...nodes.get("note")!, data: { text: "Changed remotely" } });
      act(() => listeners.get("note")!());
      expect(item.textContent).toContain("Changed remotely");
      expect(layout.snapshot).toBe(snapshot);
      expect(renders.mock.calls).toEqual([["note"]]);
      act(() => {
        column.prepend("shared", "New temporary item");
      });
      expect(renders.mock.calls).toEqual([["note"]]);
    } finally {
      unmount();
    }
    expect(listeners.size).toBe(0);
  },
);

test("resizes pixel-sized center columns symmetrically and keeps temporary preferences local", async () => {
  const { layout, host, unmount } = mountSides();
  try {
    act(() => {
      const column = layout.addColumn({ position: "center", width: 200, resize: "column" });
      column.append("shared", "One");
      column.append("shared", "Two");
    });
    const frames = host.querySelectorAll<HTMLElement>('[data-side-block-placement="center"]');
    for (const frame of frames) {
      mockBounds(frame, 40, 0, 200, 30);
    }
    await measure();
    const handle = frames[0]!.querySelector<HTMLElement>('[role="separator"]')!;
    expect(handle.getAttribute("aria-valuemax")).toBe("280");
    act(() => {
      handle.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    });
    for (const frame of frames) {
      expect(frame.style.getPropertyValue("--rivto-side-block-width")).toBe("210px");
    }
  } finally {
    unmount();
  }
});
