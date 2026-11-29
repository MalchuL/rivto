/** @jest-environment jsdom */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server.node";
import { jest } from "@jest/globals";
import { CanvasEditorProvider } from "../components/canvas-editor-provider";
import { CanvasEditor } from "../core/canvas-editor";
import { CanvasSource } from "../core/canvas-source";
import { CanvasItems } from "../components/canvas-items";
import { useElementViewState } from "./use-element-view-state";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

interface ItemProps {
  readonly id: string;
  readonly onRender: (id: string) => void;
}

/**
 * Renders an element's retained counter and increments it twice per click.
 *
 * @param props - Projected element identity under test.
 * @param props.id - Element whose transient counter is displayed.
 * @param props.onRender - Records each render with the element ID.
 * @returns A control for the element's local counter.
 */
function Item({ id, onRender }: ItemProps) {
  const [state, setState] = useElementViewState(id);
  onRender(id);
  return (
    <button
      type="button"
      data-element={id}
      onClick={() => {
        setState((previous) => ({ ...previous, count: Number(previous.count ?? 0) + 1 }));
        setState((previous) => ({ ...previous, count: Number(previous.count ?? 0) + 1 }));
      }}
    >
      {Number(state.count ?? 0)}
    </button>
  );
}

/**
 * Creates a canvas fixture with every element visible at the origin.
 *
 * @param count - Number of independently addressed elements.
 * @returns A canvas editor whose source and tools have no external effects.
 */
function createEditor(count: number): CanvasEditor {
  return new CanvasEditor({
    source: {
      getElements: () =>
        Array.from({ length: count }, (_, index) => ({
          id: `item-${index}`,
          frame: { x: 0, y: 0, width: 100, height: 100 },
          rotation: 0,
          zIndex: index,
        })),
      connect: () => () => {},
    } satisfies CanvasSource,
    tools: {
      revision: 0,
      active: undefined,
      subscribe: () => () => {},
      activate: () => {
        throw new Error("This fixture has no tools");
      },
      observeChanges: () => () => {},
      reset: () => {},
    },
  });
}

it.each([2, 200])("rerenders only the addressed view state among %i elements", (count) => {
  const renders = jest.fn();
  const editor = createEditor(count);
  const canvas = editor.canvas;
  canvas.setViewport(100, 100);
  const subscribe = jest.spyOn(canvas.viewState, "subscribe");
  const view = (
    <CanvasEditorProvider editor={editor}>
      <CanvasItems
        canvas={canvas}
        renderElement={({ id }) => <Item id={id} onRender={renders} />}
      />
    </CanvasEditorProvider>
  );
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    act(() => root.render(view));
    expect(subscribe).toHaveBeenCalledTimes(count);
    const control = host.querySelector<HTMLButtonElement>('[data-element="item-0"]')!;
    expect(control.textContent).toBe("0");
    renders.mockClear();
    act(() => control.click());
    expect(control.textContent).toBe("2");
    expect(renders.mock.calls).toEqual([["item-0"]]);
    expect(subscribe).toHaveBeenCalledTimes(count);
    act(() => canvas.setCamera({ x: -1000, y: 0, zoom: 1 }));
    expect(host.textContent).toBe("");
    act(() => canvas.setCamera({ x: 0, y: 0, zoom: 1 }));
    expect(host.querySelector('[data-element="item-0"]')?.textContent).toBe("2");
    expect(renderToStaticMarkup(view)).toContain(
      '<button type="button" data-element="item-0">2</button>',
    );
  } finally {
    act(() => root.unmount());
    editor.dispose();
  }
});
