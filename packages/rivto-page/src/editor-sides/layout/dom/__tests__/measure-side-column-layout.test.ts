/** Mounted region lookup, collision placement and reversible Page spacing. */
import { BLOCK_EDITOR_CLASSES } from "../../../../presentation/block-editor-classes";
import { BlockLayoutRegions } from "../../../../presentation/components/block-layout/block-layout-regions";
import { SideColumnSpacing } from "../side-column-spacing";
import { BLOCK_GAP_PROPERTY, measureSideColumnLayout } from "../measure-side-column-layout";
import { SideColumnLayoutObserver } from "..";
import type { SideColumnLayoutRegistration } from "../..";

/**
 * Supplies viewport bounds in the Jest environment without a DOMRect constructor.
 *
 * @param top - Vertical origin in CSS pixels.
 * @param width - Border box width.
 * @param height - Border box height.
 * @returns A rectangle starting at the left viewport edge.
 */
function createRect(top: number, width: number, height: number): DOMRect {
  return {
    x: 0,
    y: top,
    left: 0,
    top,
    width,
    height,
    bottom: top + height,
    right: width,
    toJSON: jest.fn(),
  };
}

/**
 * Mounts one registered block with a row shorter than its visible subtree.
 *
 * @param count - Number of independent columns sharing this block.
 * @returns Live elements and registered column rules with ordered items for repeated measurement passes.
 */
function createSideColumnLayoutFixture(count: number) {
  const blockRegions = new BlockLayoutRegions();
  const layoutContainer = document.createElement("div");
  const editorSurface = document.createElement("div");
  const blockShell = document.createElement("div");
  const blockRow = document.createElement("div");
  blockShell.dataset.blockId = "shared";
  layoutContainer.append(editorSurface);
  editorSurface.append(blockShell);
  blockShell.append(blockRow);
  blockRegions.register("shared", "shell", blockShell);
  blockRegions.register("shared", "row", blockRow);
  jest.spyOn(layoutContainer, "getBoundingClientRect").mockReturnValue(createRect(100, 400, 200));
  jest.spyOn(blockShell, "getBoundingClientRect").mockReturnValue(createRect(120, 400, 60));
  jest.spyOn(blockRow, "getBoundingClientRect").mockReturnValue(createRect(125, 400, 20));
  const sideItemElements = new Map<string, HTMLElement>();
  const sideColumnLayouts = new Map<string, SideColumnLayoutRegistration>();
  for (let index = 0; index < count; index++) {
    const id = String(index);
    const sideItemElement = document.createElement("div");
    sideItemElement.style.position = "absolute";
    jest.spyOn(sideItemElement, "getBoundingClientRect").mockReturnValue(createRect(0, 40, 50));
    layoutContainer.append(sideItemElement);
    sideItemElements.set(id, sideItemElement);
    sideColumnLayouts.set(id, {
      layout: { alignment: "after", spacing: "reserve", gap: 8, overlap: "down" },
      items: [{ id, blockAnchorId: "shared" }],
    });
  }
  document.body.append(layoutContainer);
  return {
    context: {
      layoutContainer,
      editorSurface,
      blockRegions,
      sideItemElements,
      sideColumnLayouts,
    },
    blockShell,
    blockRow,
  };
}

const originalResizeObserver = globalThis.ResizeObserver;
const resizeObserver = { observe: jest.fn(), unobserve: jest.fn(), disconnect: jest.fn() };
const createResizeObserver = jest.fn<ResizeObserver, [ResizeObserverCallback]>(
  () => resizeObserver,
);

beforeAll(() => {
  globalThis.ResizeObserver = createResizeObserver;
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
  document.body.replaceChildren();
});

afterAll(() => {
  globalThis.ResizeObserver = originalResizeObserver;
});

test.each([1, 200])("reads the shared shell and row once per pass across %i columns", (count) => {
  const { context, blockShell, blockRow } = createSideColumnLayoutFixture(count);
  for (const pass of [1, 2]) {
    const positionedItems = measureSideColumnLayout(context);
    expect(positionedItems.map(({ top }) => top)).toEqual(Array(count).fill(80));
    expect(blockShell.getBoundingClientRect).toHaveBeenCalledTimes(pass);
    expect(blockRow.getBoundingClientRect).toHaveBeenCalledTimes(pass);
  }
  blockShell.remove();
  expect(measureSideColumnLayout(context).length).toBe(0);
  context.editorSurface.append(blockShell);
  expect(measureSideColumnLayout(context).length).toBe(count);
});

test("reads the block gap once per pass for all automatic columns and skips fixed gaps", () => {
  const { context } = createSideColumnLayoutFixture(3);
  const { editorSurface, sideColumnLayouts } = context;
  const styles = jest.spyOn(window, "getComputedStyle");
  measureSideColumnLayout(context);
  expect(styles).not.toHaveBeenCalledWith(editorSurface);

  const first = sideColumnLayouts.get("0")!;
  const layout = { ...first.layout, gap: "auto" } as const;
  sideColumnLayouts.set("0", {
    layout,
    items: [...first.items, ...sideColumnLayouts.get("2")!.items],
  });
  sideColumnLayouts.delete("2");
  sideColumnLayouts.set("1", { layout, items: sideColumnLayouts.get("1")!.items });
  editorSurface.style.rowGap = "18px";
  for (const [blockGap, expected] of [
    ["3.5px", 3.5],
    ["0px", 0],
    ["-1px", 0],
    ["5%", 0],
  ] as const) {
    editorSurface.style.setProperty(BLOCK_GAP_PROPERTY, blockGap);
    styles.mockClear();
    const [upper, lower] = measureSideColumnLayout(context);
    expect(lower!.top - upper!.top - upper!.height).toBe(expected);
    expect(styles.mock.calls.filter(([element]) => element === editorSurface)).toHaveLength(1);
  }
});

test("reserves shared overflow once and restores authored styles on removal and teardown", () => {
  const { context, blockShell } = createSideColumnLayoutFixture(2);
  blockShell.style.setProperty("margin-bottom", "3px", "important");
  context.layoutContainer.style.minHeight = "2em";
  const columnSpacing = new SideColumnSpacing(context.layoutContainer);
  const positionedItems = measureSideColumnLayout(context);
  expect(columnSpacing.apply(positionedItems)).toBe(true);
  expect(blockShell.style.marginBottom).toBe("53px");
  expect(context.layoutContainer.style.minHeight).toBe("130px");
  expect(columnSpacing.apply(positionedItems)).toBe(false);
  expect(columnSpacing.apply([])).toBe(true);
  expect(blockShell.style.marginBottom).toBe("3px");
  columnSpacing.apply(positionedItems);
  columnSpacing.restore();
  expect(blockShell.style.marginBottom).toBe("3px");
  expect(blockShell.style.getPropertyPriority("margin-bottom")).toBe("important");
  expect(context.layoutContainer.style.minHeight).toBe("2em");
});

test("flow and static items keep their positions without expanding the document", () => {
  const { context, blockShell } = createSideColumnLayoutFixture(2);
  context.sideColumnLayouts.set("0", {
    layout: { alignment: "top", spacing: "flow", gap: 8, overlap: "down" },
    items: context.sideColumnLayouts.get("0")!.items,
  });
  context.sideItemElements.get("1")!.style.position = "static";
  const positionedItems = measureSideColumnLayout(context);
  expect(positionedItems.map(({ top }) => top)).toEqual([25, 80]);
  expect(positionedItems.map(({ idealTop }) => idealTop)).toEqual([25, 80]);
  expect(positionedItems.every((item) => !item.reserveSpace)).toBe(true);
  const columnSpacing = new SideColumnSpacing(context.layoutContainer);
  expect(columnSpacing.apply(positionedItems)).toBe(false);
  expect(blockShell.style.marginBottom).toBe("");
  expect(context.layoutContainer.style.minHeight).toBe("");
});

test.each(["down", "uniform"] as const)(
  "reserves only the anchored overflow before %s shifts neighbors",
  (overlap) => {
    const { context, blockShell } = createSideColumnLayoutFixture(1);
    const nextBlock = document.createElement("div");
    nextBlock.dataset.blockId = "next";
    const blockRow = document.createElement("div");
    nextBlock.append(blockRow);
    context.editorSurface.append(nextBlock);
    context.blockRegions.register("next", "shell", nextBlock);
    context.blockRegions.register("next", "row", blockRow);
    jest.spyOn(nextBlock, "getBoundingClientRect").mockReturnValue(createRect(180, 400, 60));
    jest.spyOn(blockRow, "getBoundingClientRect").mockReturnValue(createRect(180, 400, 20));
    const sideItemElement = document.createElement("div");
    sideItemElement.style.position = "absolute";
    context.layoutContainer.append(sideItemElement);
    context.sideItemElements.set("second", sideItemElement);
    jest.spyOn(sideItemElement, "getBoundingClientRect").mockReturnValue(createRect(0, 40, 80));
    jest
      .spyOn(context.sideItemElements.get("0")!, "getBoundingClientRect")
      .mockReturnValue(createRect(0, 40, 80));
    context.sideColumnLayouts.set("0", {
      layout: { alignment: "top", spacing: "reserve", gap: 0, overlap },
      items: [
        ...context.sideColumnLayouts.get("0")!.items,
        { id: "second", blockAnchorId: "next" },
      ],
    });
    const positionedItems = measureSideColumnLayout(context);
    expect(positionedItems.map(({ idealTop }) => idealTop)).toEqual([25, 80]);
    expect(positionedItems[1]!.top - positionedItems[0]!.top).toBe(80);
    const columnSpacing = new SideColumnSpacing(context.layoutContainer);
    columnSpacing.apply(positionedItems);
    // First row starts 5px inside its 60px shell. The next starts at the shell edge.
    expect(blockShell.style.marginBottom).toBe("25px");
    expect(nextBlock.style.marginBottom).toBe("20px");
    expect(blockShell.style.marginTop).toBe("");
    columnSpacing.restore();
  },
);

test("late callbacks and repeated disposal leave a replacement observer's styles intact", () => {
  const { context } = createSideColumnLayoutFixture(1);
  const { style } = context.layoutContainer;
  style.minHeight = "2em";
  const requestFrame = jest.spyOn(window, "requestAnimationFrame").mockReturnValue(0);
  const onLayout = jest.fn();
  const first = new SideColumnLayoutObserver(context, onLayout);
  const [[notifyResize]] = createResizeObserver.mock.calls;
  const [[cancelledFrame]] = requestFrame.mock.calls;
  first.dispose();
  expect(style.minHeight).toBe("2em");
  const second = new SideColumnLayoutObserver(context, jest.fn());
  try {
    expect(style.minHeight).toBe("130px");
    notifyResize([], resizeObserver);
    cancelledFrame(0);
    first.dispose();
    expect(onLayout).toHaveBeenCalledTimes(1);
    expect(requestFrame).toHaveBeenCalledTimes(2);
    expect(style.minHeight).toBe("130px");
  } finally {
    second.dispose();
  }
  expect(style.minHeight).toBe("2em");
});

test("coalesces resize and layout controller requests, cancels pending work and restores styles", () => {
  const { context, blockShell } = createSideColumnLayoutFixture(1);
  const requestFrame = jest.spyOn(window, "requestAnimationFrame").mockReturnValue(0);
  const cancelFrame = jest.spyOn(window, "cancelAnimationFrame");
  const disconnectMutations = jest.spyOn(MutationObserver.prototype, "disconnect");
  const onLayout = jest.fn();
  const observer = new SideColumnLayoutObserver(context, onLayout);
  const [[notifyResize]] = createResizeObserver.mock.calls;
  try {
    expect(onLayout).toHaveBeenCalledWith(new Map([["0", 80]]));
    expect(blockShell.style.marginBottom).toBe("50px");
    // Settle the initial margin adjustment before testing requests from the layout controller.
    requestFrame.mock.calls[0][0](0);
    requestFrame.mockClear();
    notifyResize([], resizeObserver);
    expect(requestFrame).toHaveBeenCalledTimes(1);
    observer.scheduleLayoutUpdate();
    const { layout, items } = context.sideColumnLayouts.get("0")!;
    context.sideColumnLayouts.set("0", { layout: { ...layout, alignment: "before" }, items });
    observer.scheduleLayoutUpdate();
    expect(requestFrame).toHaveBeenCalledTimes(1);
    requestFrame.mock.calls[0][0](16);
    expect(onLayout).toHaveBeenCalledTimes(3);
    expect(onLayout).toHaveBeenLastCalledWith(new Map([["0", -30]]));
    expect(blockShell.style.marginTop).toBe("50px");
  } finally {
    observer.dispose();
  }
  observer.scheduleLayoutUpdate();
  expect(requestFrame).toHaveBeenCalledTimes(2);
  expect(cancelFrame).toHaveBeenCalledTimes(1);
  expect(cancelFrame).toHaveBeenCalledWith(0);
  expect(blockShell.style.marginTop).toBe("");
  expect(blockShell.style.marginBottom).toBe("");
  expect(resizeObserver.disconnect).toHaveBeenCalledTimes(1);
  expect(disconnectMutations).toHaveBeenCalledTimes(1);
});

test.each([1, 200])(
  "repositions a note when the block tree grows above its anchor (preceding blocks = %i)",
  (count) => {
    const { context, blockShell, blockRow } = createSideColumnLayoutFixture(1);
    const tree = document.createElement("div");
    tree.className = BLOCK_EDITOR_CLASSES.tree;
    context.editorSurface.append(tree);
    for (let index = 0; index < count; index++) {
      tree.append(document.createElement("div"));
    }
    tree.append(blockShell);
    const { items, layout } = context.sideColumnLayouts.get("0")!;
    context.sideColumnLayouts.set("0", {
      items,
      layout: { ...layout, spacing: "flow", alignment: "top" },
    });
    const requestFrame = jest.spyOn(window, "requestAnimationFrame").mockReturnValue(1);
    const onLayout = jest.fn();
    const observer = new SideColumnLayoutObserver(context, onLayout);
    try {
      expect(onLayout).toHaveBeenLastCalledWith(new Map([["0", 25]]));
      expect(resizeObserver.observe).toHaveBeenCalledWith(tree);
      // Only the tree is added to the surface, container, shell, row and note.
      expect(resizeObserver.observe).toHaveBeenCalledTimes(6);
      // A late image moves the anchor down 96px within a fixed-height editor.
      jest.spyOn(blockShell, "getBoundingClientRect").mockReturnValue(createRect(216, 400, 60));
      jest.spyOn(blockRow, "getBoundingClientRect").mockReturnValue(createRect(221, 400, 20));
      const [[notifyResize]] = createResizeObserver.mock.calls;
      notifyResize([], resizeObserver);
      expect(requestFrame).toHaveBeenCalledTimes(1);
      requestFrame.mock.calls[0][0](16);
      expect(onLayout).toHaveBeenLastCalledWith(new Map([["0", 121]]));
      expect(resizeObserver.observe).toHaveBeenCalledTimes(6);
    } finally {
      observer.dispose();
    }
  },
);

test("replaces only the changed resize target when a shared row remounts", async () => {
  const { context, blockRow } = createSideColumnLayoutFixture(2);
  const requestFrame = jest.spyOn(window, "requestAnimationFrame").mockReturnValue(1);
  const onLayout = jest.fn();
  const observer = new SideColumnLayoutObserver(context, onLayout);
  try {
    // Surface, container, shared shell, shared row and two side item wrappers.
    expect(resizeObserver.observe).toHaveBeenCalledTimes(6);
    requestFrame.mock.calls[0][0](0);
    expect(requestFrame).toHaveBeenCalledTimes(1);
    const replacement = document.createElement("div");
    jest.spyOn(replacement, "getBoundingClientRect").mockReturnValue(createRect(135, 400, 20));
    blockRow.replaceWith(replacement);
    context.blockRegions.register("shared", "row", replacement);
    await Promise.resolve();
    expect(requestFrame).toHaveBeenCalledTimes(2);
    requestFrame.mock.calls[1][0](16);
    expect(replacement.getBoundingClientRect).toHaveBeenCalledTimes(1);
    expect(resizeObserver.unobserve).toHaveBeenCalledTimes(1);
    expect(resizeObserver.unobserve).toHaveBeenCalledWith(blockRow);
    expect(resizeObserver.observe).toHaveBeenCalledTimes(7);
    expect(resizeObserver.observe).toHaveBeenLastCalledWith(replacement);
    expect(onLayout).toHaveBeenCalledTimes(3);
  } finally {
    observer.dispose();
  }
});

test("restores spacing and disconnects both observers if initial publication fails", () => {
  const { context, blockShell } = createSideColumnLayoutFixture(1);
  const disconnectMutations = jest.spyOn(MutationObserver.prototype, "disconnect");
  expect(
    () =>
      new SideColumnLayoutObserver(context, () => {
        throw new Error("publication failed");
      }),
  ).toThrow("publication failed");
  expect(blockShell.style.marginTop).toBe("");
  expect(blockShell.style.marginBottom).toBe("");
  expect(context.layoutContainer.style.minHeight).toBe("");
  expect(resizeObserver.disconnect).toHaveBeenCalledTimes(1);
  expect(disconnectMutations).toHaveBeenCalledTimes(1);
});
