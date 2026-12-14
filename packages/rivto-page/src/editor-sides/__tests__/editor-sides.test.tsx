import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  BlockEditor,
  BlockEditorController,
  EditorSideRegistry,
  EditorSides,
  type EditorSide,
  type EditorSideRendererProps,
} from "../../index";
import { TestBlockEditorAdapter } from "../../test-utils/test-block-editor-adapter";

const side: EditorSide = {
  id: "note",
  blockAnchorId: "shared",
  type: "test.note",
  placement: "right",
  spacing: "reserve",
  createdAt: 0,
  width: 200,
  data: "Note",
};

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
 * Renders ordinary host controls using only the standalone renderer contract.
 *
 * @param props - Registered side and its host-owned mutation callbacks.
 * @param props.side - Detached record with the displayed label.
 * @param props.update - Accepts replacement renderer data.
 * @param props.remove - Requests deletion of the current side.
 * @returns A connector card with edit and removal controls.
 */
function Note({ side, update, remove }: EditorSideRendererProps) {
  return (
    <div data-side-block-card>
      {String(side.data)}
      <button onClick={() => update("Edited")}>Edit</button>
      <button onClick={remove}>Remove</button>
    </div>
  );
}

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
 * Mounts two standalone Page editors with the same block identity, nested foreign occurrence first.
 *
 * @param sides - Host-owned side records to display.
 * @returns The mounted occurrence, adapter, mutation spies, and teardown for both controllers.
 */
function mountSides(sides: readonly EditorSide[] = [side]) {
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
  const registry = new EditorSideRegistry();
  registry.register({ type: side.type, render: Note });
  const onUpdateData = jest.fn(() => true);
  const onUpdateWidth = jest.fn(() => true);
  const onRemove = jest.fn(() => true);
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
      <EditorSides
        root={root}
        sides={sides}
        registry={registry}
        onUpdateData={onUpdateData}
        onUpdateWidth={onUpdateWidth}
        onRemove={onRemove}
      >
        <BlockEditor editor={editor} ref={setRoot} />
      </EditorSides>
    );
  }
  act(() => view.render(<Fixture />));
  const root = host.querySelector<HTMLElement>("[data-rivto-block-editor]")!;
  const item = host.querySelector<HTMLElement>("[data-side-block-id]")!;
  const unmount = () => {
    act(() => view.unmount());
    nested.destroy();
    editor.destroy();
    host.remove();
  };
  return { adapter, host, root, item, onUpdateData, onUpdateWidth, onRemove, unmount };
}

test.each([false, true])(
  "uses only the mounted occurrence, including after virtual remount (multiple anchors %s)",
  async (multiple) => {
    const sides = multiple ? [side, { ...side, id: "other", blockAnchorId: "other" }] : [side];
    const { adapter, host, root, item, unmount } = mountSides(sides);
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
      expect(query).toHaveBeenCalledWith(multiple ? "[data-block-id]" : '[data-block-id="shared"]');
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
    expect(onUpdateData).toHaveBeenCalledWith(side.id, "Edited");
    expect(onRemove).toHaveBeenCalledWith(side.id);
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
    expect(onUpdateWidth.mock.calls).toEqual([[side.id, 240]]);
    handle.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    expect(onUpdateWidth.mock.calls).toEqual([
      [side.id, 240],
      [side.id, 190],
    ]);
  } finally {
    unmount();
  }
});
