/** React membership, mounted block lookup and reversible DOM placement for one Page. */
import { act, Fragment, StrictMode, useState, type ComponentType } from "react";
import { createRoot } from "react-dom/client";
import { renderToString } from "react-dom/server.node";
import { BlockLayoutRegions } from "../../presentation/components/block-layout/block-layout-regions";
import { TestBlockEditorAdapter } from "../../test-utils/test-block-editor-adapter";
import {
  EditorSides,
  SideColumnsController,
  type SideColumnBridge,
  type SideColumnOptions,
  type SideColumnRenderProps,
} from "..";

const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
const previousEnvironment = environment.IS_REACT_ACT_ENVIRONMENT;
const originalResizeObserver = globalThis.ResizeObserver;
const disconnect = jest.fn();
const createResizeObserver = jest.fn(() => ({
  observe: jest.fn(),
  unobserve: jest.fn(),
  disconnect,
}));
const cleanups: (() => void)[] = [];

const listBridge: SideColumnBridge = {
  /**
   * Preserves the host's class name and displays this column in document flow.
   *
   * @param props - Column options and the side items chosen by its renderer.
   * @param props.className - Identifies the custom column in either presentation.
   * @param props.children - The list entries in render order.
   * @returns One ordinary list outside the anchored layout.
   */
  Column: ({ children, className }) => <ol className={className}>{children}</ol>,
  /**
   * Renders one note without registering a DOM wrapper for measurement.
   *
   * @param props - Side item supplied by the custom or default renderer.
   * @param props.item - Original note from the controller snapshot.
   * @returns A list entry containing this note's content.
   */
  Item: ({ item }) => <li>{item.content}</li>,
};

/** Supplies deterministic item IDs in jsdom, which lacks crypto.randomUUID. */
class TestSideColumnsController extends SideColumnsController {
  private nextId = 0;

  /**
   * Allocates one sequence across all columns of the mounted test Page.
   *
   * @returns A unique decimal item ID for this test.
   */
  protected override generateId(): string {
    return String(++this.nextId);
  }
}

beforeAll(() => {
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver = createResizeObserver;
});

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) {
    cleanup();
  }
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

afterAll(() => {
  environment.IS_REACT_ACT_ENVIRONMENT = previousEnvironment;
  globalThis.ResizeObserver = originalResizeObserver;
});

/**
 * Mounts an independent Page with one registered row and one unmounted anchor.
 *
 * @param render - Host component for notes, omitted for the default right placement.
 * @param Wrapper - React boundary used for the entire lifetime of this root.
 * @returns The mounted editor, its host-owned resources and a way to attach or detach its surface.
 */
function mountPage(render?: ComponentType<SideColumnRenderProps>, Wrapper = Fragment) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const adapter = new TestBlockEditorAdapter();
  adapter.setNode("block");
  adapter.setNode("collapsed");
  const controller = new TestSideColumnsController(adapter.blocks);
  const notes = controller.addColumn("notes", render);
  const blockRegions = new BlockLayoutRegions();
  cleanups.push(() => {
    act(() => root.unmount());
    controller.destroy();
    blockRegions.destroy();
    host.remove();
  });

  /**
   * Renders the same editor subtree while the host attaches or detaches its surface.
   *
   * @param surface - Borrowed root, initially null until the editor is available.
   * @param bridge - Optional replacement for the anchored column and item components.
   * @returns Commits the wrapper and runs the layout effect before assertions.
   */
  function renderSides(surface: HTMLElement | null = editorSurface, bridge?: SideColumnBridge) {
    const props = { controller, editorSurface: surface, blockRegions, bridge };
    act(() => {
      root.render(
        <Wrapper>
          <EditorSides {...props}>
            <main>
              <section>
                <p>Paragraph</p>
              </section>
            </main>
          </EditorSides>
        </Wrapper>,
      );
    });
  }

  renderSides(null);
  const editorSurface = host.querySelector("main")!;
  const shell = host.querySelector("section")!;
  const row = host.querySelector("p")!;
  blockRegions.register("block", "shell", shell);
  blockRegions.register("block", "row", row);
  return { host, root, controller, notes, blockRegions, shell, row, renderSides };
}

/**
 * Waits for MutationObserver delivery before queuing the assertion behind the layout pass.
 *
 * @returns Resolves after the frame requested by an editor subtree mutation or a local rule change.
 */
async function measureLayout(): Promise<void> {
  await Promise.resolve();
  await new Promise(requestAnimationFrame);
}

type ColumnSettings =
  | (SideColumnOptions & {
      /** The test renderer can show just the first few notes while retaining the whole snapshot. */
      readonly visibleCount?: number;
    })
  | null;

/**
 * Creates a host renderer whose settings can change without rendering the editor or editing notes.
 *
 * @param initial - Initial column props, or null to delay mounting the column.
 * @returns The component to register and an update that waits for the next layout frame.
 */
function createNotesRenderer(initial: ColumnSettings) {
  let setSettings: (settings: ColumnSettings) => void;

  /**
   * Keeps the presentation settings local to this mounted renderer.
   *
   * @param props - The host's current bridge and the column's side items in snapshot order.
   * @param props.bridge - Components chosen by the Page for the current render.
   * @param props.items - Notes to display with their original identities.
   * @returns The registered view, or null while the host hides its column.
   */
  function Notes({ bridge, items }: SideColumnRenderProps) {
    const [settings, update] = useState(initial);
    setSettings = update;
    if (!settings) {
      return null;
    }
    const { visibleCount, ...options } = settings;
    const visibleItems = visibleCount === undefined ? items : items.slice(0, visibleCount);
    return (
      <bridge.Column {...options}>
        {visibleItems.map((item) => (
          <bridge.Item key={item.id} item={item} />
        ))}
      </bridge.Column>
    );
  }

  /**
   * Commits a local state change without delivering any resize notifications.
   *
   * @param settings - Replacement props, or null to unmount the view.
   * @returns Resolves after React commits and the next layout frame runs.
   */
  async function changeSettings(settings: ColumnSettings) {
    act(() => setSettings(settings));
    await measureLayout();
  }

  return { Notes, changeSettings };
}

test.each([1, 200])(
  "keeps content mounted for %i items through missing and restored anchors",
  async (count) => {
    const { host, notes, controller, blockRegions, shell, row, renderSides } = mountPage();
    const Note = jest.fn(() => <input />);
    act(() => {
      notes.append("block", <Note />);
      for (let index = 1; index < count; index++) {
        notes.append("collapsed", <Note />);
      }
    });
    const id = controller.snapshot[0].items[0].id;
    const lookup = jest.spyOn(blockRegions, "get");
    renderSides();
    expect(host.querySelectorAll("main")).toHaveLength(1);
    expect(host.querySelectorAll("input")).toHaveLength(count);
    const first = host.querySelector<HTMLElement>(`[data-side-item-id="${id}"]`)!;
    const input = first.querySelector("input")!;
    input.value = "draft";
    expect(first.style.top).toBe("0px");
    expect(first.style.visibility).toBe("visible");
    expect(lookup).toHaveBeenCalledTimes(count === 1 ? 2 : 3);
    row.remove();
    await measureLayout();
    expect(first.style.visibility).toBe("hidden");
    expect(first.style.top).toBe("");
    expect(host.querySelector("input")).toBe(input);
    shell.append(row);
    await measureLayout();
    expect(first.style.visibility).toBe("visible");
    expect(ResizeObserver).toHaveBeenCalledTimes(1);
    input.focus();
    act(() => {
      notes.prepend("block", "First");
    });
    // Two zero-height jsdom items split the default 8px gap around the row center.
    expect(first.style.top).toBe("4px");
    expect(host.querySelector("input")).toBe(input);
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe("draft");
    expect(Note).toHaveBeenCalledTimes(count);
    expect(ResizeObserver).toHaveBeenCalledTimes(1);
    expect(disconnect).not.toHaveBeenCalled();
    renderSides(null);
    expect(first.style.visibility).toBe("hidden");
    expect(disconnect).toHaveBeenCalledTimes(1);
    renderSides();
    expect(first.style.visibility).toBe("visible");
    expect(first.querySelector("input")).toBe(input);
  },
);

test("makes a custom column inert before React attempts to autofocus its input", () => {
  const { root, controller, notes, blockRegions, host } = mountPage();
  act(() => root.render(null));
  notes.append("block", <input autoFocus />);
  // jsdom does not enforce inert. Inspect the ancestor at the moment React calls focus().
  let inertAtFocus = false;
  jest.spyOn(HTMLInputElement.prototype, "focus").mockImplementation(function (
    this: HTMLInputElement,
  ) {
    inertAtFocus = this.closest("[data-side-layout][inert]") !== null;
  });
  const props = { controller, blockRegions, editorSurface: null, bridge: listBridge };
  act(() => root.render(<EditorSides {...props} inert />));
  expect(inertAtFocus).toBe(true);
  const input = host.querySelector("input")!;
  act(() => root.render(<EditorSides {...props} />));
  expect(host.querySelector("input")).toBe(input);
  expect(input.closest("[inert]")).toBeNull();
});

test("keeps notes hidden before hydration and while waiting for an editor surface", () => {
  const { host, controller, notes, blockRegions, renderSides } = mountPage();
  act(() => {
    notes.append("block", <input style={{ visibility: "visible" }} />);
  });
  const markup = document.createElement("div");
  markup.innerHTML = renderToString(
    <EditorSides controller={controller} blockRegions={blockRegions} editorSurface={null} />,
  );
  expect(markup.querySelector("input")!.parentElement!.hidden).toBe(true);
  const frame = host.querySelector("input")!.parentElement!;
  expect(frame.hasAttribute("inert")).toBe(true);
  renderSides();
  expect(frame.hidden).toBe(false);
  expect(frame.hasAttribute("inert")).toBe(false);
});

test.each(["anchor", "surface"])(
  "makes the draft inert without its %s and uses the new height on the first pass back",
  async (missing) => {
    const { host, notes, shell, row, renderSides } = mountPage();
    act(() => {
      notes.append("block", <input style={{ visibility: "visible", pointerEvents: "auto" }} />);
    });
    renderSides();
    const input = host.querySelector("input")!;
    const frame = input.parentElement!;
    input.value = "draft";
    expect(frame.hasAttribute("inert")).toBe(false);
    if (missing === "anchor") {
      row.remove();
      await measureLayout();
    } else {
      renderSides(null);
    }
    expect(frame.hasAttribute("inert")).toBe(true);
    const bounds = frame.getBoundingClientRect();
    const read = jest
      .spyOn(frame, "getBoundingClientRect")
      .mockReturnValue({ ...bounds, height: 60 });
    if (missing === "anchor") {
      shell.append(row);
      await measureLayout();
    } else {
      renderSides();
    }
    expect(read).toHaveBeenCalledTimes(1);
    expect(frame.style.top).toBe("-30px");
    expect(frame.hasAttribute("inert")).toBe(false);
    expect(host.querySelector("input")).toBe(input);
    expect(input.value).toBe("draft");
  },
);

test("rejects a nested Page's item outside its own column even with the same item ID", () => {
  const adapter = new TestBlockEditorAdapter();
  adapter.setNode("block");
  const outer = new TestSideColumnsController(adapter.blocks);
  const nested = new TestSideColumnsController(adapter.blocks);
  const blockRegions = new BlockLayoutRegions();
  cleanups.push(() => {
    outer.destroy();
    nested.destroy();
    blockRegions.destroy();
  });
  const notes = nested.addColumn("notes", ({ bridge, items }) => <bridge.Item item={items[0]} />);
  const nestedId = notes.append("block", "Nested note");
  const outerId = outer
    .addColumn("notes")
    .append(
      "block",
      <EditorSides controller={nested} blockRegions={blockRegions} editorSurface={null} />,
    );
  expect(outerId).toBe(nestedId);
  expect(() =>
    renderToString(
      <EditorSides controller={outer} blockRegions={blockRegions} editorSurface={null} />,
    ),
  ).toThrow(/SideItemView.*bridge\.Column.*EditorSides/);
});

test("restores spacing and releases only view resources on detach", async () => {
  const centered = { position: "center", width: "75%", alignment: "after" } as const;
  const { Notes, changeSettings } = createNotesRenderer(centered);
  const { host, controller, notes, shell, root, renderSides } = mountPage(Notes);
  const subscribe = jest.spyOn(controller, "subscribe");
  renderSides();
  expect(ResizeObserver).not.toHaveBeenCalled();
  act(() => {
    notes.append("block", "A");
  });
  const frame = host.querySelector<HTMLElement>("[data-side-item-id]")!;
  expect(frame.style.visibility).toBe("visible");
  const bounds = frame.getBoundingClientRect();
  jest.spyOn(shell, "getBoundingClientRect").mockReturnValue({ ...bounds, height: 20, bottom: 20 });
  jest.spyOn(frame, "getBoundingClientRect").mockReturnValue({ ...bounds, height: 50 });
  shell.style.setProperty("margin-bottom", "2px", "important");
  renderSides(null);
  renderSides();
  const container = host.querySelector<HTMLElement>("[data-side-layout]")!;
  expect(frame.parentElement!.style.width).toBe("75%");
  expect(shell.style.marginBottom).toBe("52px");
  expect(frame.style.top).toBe("20px");
  expect(container.style.minHeight).toBe("70px");
  await measureLayout();
  await changeSettings({ ...centered, spacing: "flow" });
  expect(shell.style.marginBottom).toBe("2px");
  expect(container.style.minHeight).toBe("");
  await changeSettings({ position: "left", alignment: "bottom", spacing: "flow" });
  expect(frame.style.top).toBe("-50px");
  expect(frame.parentElement!.style.right).toBe("100%");
  await changeSettings(centered);
  expect(shell.style.marginBottom).toBe("52px");
  expect(subscribe).not.toHaveBeenCalled();
  act(() => root.render(null));
  expect(shell.style.marginBottom).toBe("2px");
  expect(shell.style.getPropertyPriority("margin-bottom")).toBe("important");
  expect(container.style.minHeight).toBe("");
  expect(ResizeObserver).toHaveBeenCalledTimes(2);
  expect(disconnect).toHaveBeenCalledTimes(2);
  const read = jest.spyOn(controller, "snapshot", "get");
  expect(notes.append("block", "B")).toBe("2");
  expect(read).not.toHaveBeenCalled();
  renderSides(null);
  expect(host.querySelectorAll("[data-side-item-id]")).toHaveLength(2);
  act(() => controller.destroy());
  expect(host.querySelector("[data-side-column]")).toBeNull();
});

test("changes gap, alignment and width without losing focus, text or sibling content", async () => {
  const initial = { width: 120, spacing: "flow" } as const;
  const { Notes, changeSettings } = createNotesRenderer(initial);
  const { host, notes, controller, renderSides } = mountPage(Notes);
  const OtherColumn = jest.fn(createNotesRenderer({}).Notes);
  const Other = jest.fn(() => <button>Other</button>);
  act(() => {
    notes.append("block", "First");
    notes.append("block", <input />);
    controller.addColumn("other", OtherColumn).append("block", <Other />);
  });
  renderSides();
  const notify = jest.fn();
  const stop = controller.subscribe(notify);
  const input = host.querySelector("input")!;
  input.value = "draft";
  input.focus();
  const frame = input.parentElement!;
  const column = host.querySelector<HTMLElement>('[data-side-column="notes"]')!;
  expect(column.style.width).toBe("120px");
  expect(column.querySelector('[role="separator"]')).toBeNull();
  expect(frame.style.top).toBe("4px");
  await changeSettings({ ...initial, gap: 12 });
  expect(frame.style.top).toBe("6px");
  const top = { ...initial, gap: 12, alignment: "top" } as const;
  await changeSettings(top);
  expect(frame.style.top).toBe("12px");
  await changeSettings({ ...top, width: "75%", position: "center", offset: -14 });
  expect(column.style.width).toBe("75%");
  expect(column.style.left).toBe("50%");
  expect(column.style.marginLeft).toBe("-14px");
  expect(column.querySelector('[role="separator"]')).toBeNull();
  expect(notify).not.toHaveBeenCalled();
  expect(ResizeObserver).toHaveBeenCalledTimes(1);
  stop();
  act(() => {
    notes.prepend("block", "Earlier");
  });
  expect(frame.style.top).toBe("24px");
  expect(column.querySelector("input")).toBe(input);
  expect(document.activeElement).toBe(input);
  expect(input.value).toBe("draft");
  expect(OtherColumn).toHaveBeenCalledTimes(1);
  expect(Other).toHaveBeenCalledTimes(1);
  expect(host.querySelector("button")!.parentElement!.style.top).toBe("0px");
});

test("measures two edited columns once in snapshot order without replacing their observer", () => {
  const { host, notes, controller, blockRegions, renderSides } = mountPage();
  act(() => {
    notes.append("block", "A");
    controller.addColumn("other").append("block", "B");
  });
  renderSides();
  const first = host.querySelector<HTMLElement>('[data-side-column="notes"] [data-side-item-id]')!;
  const second = host.querySelector<HTMLElement>('[data-side-column="other"] [data-side-item-id]')!;
  const lookup = jest.spyOn(blockRegions, "get");

  act(() => {
    notes.prepend("block", "Before A");
    controller.getColumn("other")!.append("block", "After B");
  });
  expect(first.style.top).toBe("4px");
  expect(second.style.top).toBe("-4px");
  expect(lookup).toHaveBeenCalledTimes(2);
  expect(ResizeObserver).toHaveBeenCalledTimes(1);
  expect(disconnect).not.toHaveBeenCalled();
});

test("editing a column that renders nothing leaves mounted columns and their observer alone", () => {
  const { notes, controller, blockRegions, renderSides } = mountPage();
  const HiddenColumn = jest.fn(() => null);
  act(() => {
    notes.append("block", "Visible");
    controller.addColumn("hidden", HiddenColumn);
  });
  renderSides();
  const lookup = jest.spyOn(blockRegions, "get");
  HiddenColumn.mockClear();

  act(() => {
    controller.getColumn("hidden")!.append("block", "Hidden");
  });
  expect(HiddenColumn).toHaveBeenCalledTimes(1);
  expect(lookup).not.toHaveBeenCalled();
  expect(ResizeObserver).toHaveBeenCalledTimes(1);
  expect(disconnect).not.toHaveBeenCalled();
});

test("switches custom and default columns to lists and back on the same snapshot", async () => {
  const { Notes } = createNotesRenderer({ className: "custom", alignment: "top" });
  const { controller, notes, host, blockRegions, shell, renderSides } = mountPage(Notes);
  shell.style.setProperty("margin-bottom", "2px", "important");
  act(() => {
    notes.append("block", "A");
    notes.append("block", "B");
    controller.addColumn("other").append("block", "C");
  });
  const snapshot = controller.snapshot;
  renderSides();
  expect(shell.style.marginBottom).toBe("10px");
  const lookup = jest.spyOn(blockRegions, "get");
  renderSides(undefined, listBridge);
  await measureLayout();
  expect(host.querySelectorAll("ol")).toHaveLength(2);
  expect(host.querySelector("ol.custom")!.textContent).toBe("AB");
  const entries = Array.from(host.querySelectorAll("li"), (item) => item.textContent);
  expect(entries).toEqual(["A", "B", "C"]);
  expect(host.querySelector("[data-side-item-id]")).toBeNull();
  expect(shell.style.marginBottom).toBe("2px");
  expect(shell.style.getPropertyPriority("margin-bottom")).toBe("important");
  expect(lookup).not.toHaveBeenCalled();
  expect(disconnect).toHaveBeenCalledTimes(1);
  expect(ResizeObserver).toHaveBeenCalledTimes(1);
  renderSides();
  expect(host.querySelectorAll("[data-side-item-id]")).toHaveLength(3);
  expect(shell.style.marginBottom).toBe("10px");
  expect(controller.snapshot).toBe(snapshot);
});

test("mounts and releases individual items while the column and snapshot stay in place", async () => {
  const { Notes, changeSettings } = createNotesRenderer({ visibleCount: 0 });
  const { controller, notes, host, shell, renderSides } = mountPage(Notes);
  act(() => {
    notes.append("block", "A");
    notes.append("block", "B");
  });
  renderSides();
  const snapshot = controller.snapshot;
  const column = host.querySelector<HTMLElement>("[data-side-column]")!;
  expect(ResizeObserver).not.toHaveBeenCalled();
  await changeSettings({ visibleCount: 1 });
  const first = column.querySelector<HTMLElement>("[data-side-item-id]")!;
  expect(first.style.top).toBe("0px");
  await changeSettings({ visibleCount: 2 });
  expect(first.style.top).toBe("-4px");
  expect(shell.style.marginBottom).toBe("4px");
  // Let the pass queued by the margin change finish before testing item removal on its own.
  await measureLayout();
  await changeSettings({ visibleCount: 1 });
  expect(first.style.top).toBe("0px");
  expect(shell.style.marginBottom).toBe("");
  expect(disconnect).not.toHaveBeenCalled();
  await changeSettings({ visibleCount: 0 });
  expect(disconnect).toHaveBeenCalledTimes(1);
  expect(column.childElementCount).toBe(0);
  await changeSettings({ visibleCount: 2 });
  expect(ResizeObserver).toHaveBeenCalledTimes(2);
  expect(column.isConnected).toBe(true);
  expect(column.childElementCount).toBe(2);
  expect(shell.style.marginBottom).toBe("4px");
  expect(controller.snapshot).toBe(snapshot);
});

test("keeps overlap rules and identical column and item IDs local to each Page", async () => {
  const { Notes, changeSettings } = createNotesRenderer({});
  const first = mountPage(Notes);
  const second = mountPage();
  for (const page of [first, second]) {
    const next = document.createElement("section");
    const row = document.createElement("p");
    next.append(row);
    page.shell.after(next);
    page.blockRegions.register("collapsed", "shell", next);
    page.blockRegions.register("collapsed", "row", row);
    act(() => {
      page.notes.append("block", "A");
      page.notes.append("collapsed", "B");
    });
    page.renderSides();
  }
  const firstItems = first.host.querySelectorAll<HTMLElement>("[data-side-item-id]");
  const secondItems = second.host.querySelectorAll<HTMLElement>("[data-side-item-id]");
  expect(firstItems[1].style.top).toBe("8px");
  expect(secondItems[1].style.top).toBe("8px");
  await changeSettings({ overlap: "uniform" });
  expect(firstItems[0].style.top).toBe("-4px");
  expect(firstItems[1].style.top).toBe("4px");
  expect(secondItems[0].style.top).toBe("0px");
  expect(secondItems[1].style.top).toBe("8px");
  first.renderSides(null);
  expect(firstItems[0].style.visibility).toBe("hidden");
  expect(secondItems[0].style.visibility).toBe("visible");
});

test("mounts a delayed view, releases its space while hidden and remounts in StrictMode", async () => {
  const { Notes, changeSettings } = createNotesRenderer(null);
  const { controller, notes, host, shell, root, renderSides } = mountPage(Notes, StrictMode);
  shell.style.setProperty("margin-bottom", "2px", "important");
  renderSides();
  expect(ResizeObserver).not.toHaveBeenCalled();
  act(() => {
    notes.append("block", "A");
    notes.append("block", "B");
  });
  const snapshot = controller.snapshot;
  const container = host.querySelector<HTMLElement>("[data-side-layout]")!;
  expect(host.querySelector("[data-side-column]")).toBeNull();
  expect(ResizeObserver).not.toHaveBeenCalled();
  await changeSettings({ alignment: "top", gap: 12 });
  const createdOnMount = createResizeObserver.mock.calls.length;
  expect(createdOnMount).toBeGreaterThan(0);
  expect(disconnect).toHaveBeenCalledTimes(createdOnMount - 1);
  const first = host.querySelector<HTMLElement>("[data-side-item-id]")!;
  expect(first.style.visibility).toBe("visible");
  expect(shell.style.marginBottom).toBe("14px");
  expect(container.style.minHeight).toBe("12px");
  // Let margin adjustments settle so only the renderer can request the next measurement.
  await measureLayout();
  await changeSettings(null);
  expect(first.isConnected).toBe(false);
  expect(host.querySelector("[data-side-column]")).toBeNull();
  expect(shell.style.marginBottom).toBe("2px");
  expect(shell.style.getPropertyPriority("margin-bottom")).toBe("important");
  expect(container.style.minHeight).toBe("");
  expect(disconnect).toHaveBeenCalledTimes(createResizeObserver.mock.calls.length);
  await measureLayout();
  await changeSettings({ alignment: "top", gap: 6 });
  const createdAfterRemount = createResizeObserver.mock.calls.length;
  expect(createdAfterRemount).toBeGreaterThan(createdOnMount);
  expect(disconnect).toHaveBeenCalledTimes(createdAfterRemount - 1);
  const items = host.querySelectorAll<HTMLElement>("[data-side-item-id]");
  expect(items).toHaveLength(2);
  expect(items[1].textContent).toBe("B");
  expect(items[1].style.top).toBe("6px");
  expect(shell.style.marginBottom).toBe("8px");
  expect(controller.snapshot).toBe(snapshot);
  act(() => root.render(null));
  await measureLayout();
  expect(shell.style.marginBottom).toBe("2px");
  expect(container.style.minHeight).toBe("");
  expect(disconnect).toHaveBeenCalledTimes(createResizeObserver.mock.calls.length);
});

test("keeps the replacement registration when a column ID is reused before the next frame", async () => {
  const { host, notes, controller, shell, renderSides } = mountPage();
  renderSides();
  act(() => {
    notes.append("block", "Old A");
    notes.append("block", "Old B");
  });
  expect(shell.style.marginBottom).toBe("4px");
  act(() => {
    controller.removeColumn(notes);
    const { Notes } = createNotesRenderer({
      position: "left",
      alignment: "top",
      gap: 0,
      spacing: "flow",
    });
    const replacement = controller.addColumn("notes", Notes);
    replacement.append("block", "Replacement");
    replacement.append("block", "Neighbor");
  });
  await measureLayout();
  const items = host.querySelectorAll<HTMLElement>("[data-side-item-id]");
  expect(items).toHaveLength(2);
  expect(items[0].textContent).toBe("Replacement");
  expect(items[0].style.visibility).toBe("visible");
  expect(items[1].style.top).toBe("0px");
  expect(shell.style.marginBottom).toBe("");
  expect(shell.style.marginTop).toBe("");
});
