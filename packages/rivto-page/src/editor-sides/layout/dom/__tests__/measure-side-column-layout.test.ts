/** Mounted region lookup, collision placement and reversible Page spacing. */
import { BlockLayoutRegions } from "../../../../presentation/components/block-layout/block-layout-regions";
import { SideColumnSpacing } from "../side-column-spacing";
import { measureSideColumnLayout } from "../measure-side-column-layout";
import { observeSideColumnLayout, type SideColumnLayout } from "../..";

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
 * @returns Live elements and ordered column snapshots for repeated measurement passes.
 */
function createSideLayoutFixture(count: number) {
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
  const sideColumnLayouts = new Map<string, SideColumnLayout>();
  const sideColumnSnapshots = Array.from({ length: count }, (_, index) => {
    const id = String(index);
    const sideItemElement = document.createElement("div");
    sideItemElement.style.position = "absolute";
    jest.spyOn(sideItemElement, "getBoundingClientRect").mockReturnValue(createRect(0, 40, 50));
    layoutContainer.append(sideItemElement);
    sideItemElements.set(id, sideItemElement);
    sideColumnLayouts.set(id, {
      alignment: "after",
      spacing: "reserve",
      gap: 8,
      overlap: "down",
    });
    return { id, items: [{ id, blockAnchorId: "shared", content: null }] };
  });
  document.body.append(layoutContainer);
  return {
    context: {
      layoutContainer,
      editorSurface,
      blockRegions,
      sideItemElements,
      sideColumnLayouts,
    },
    sideColumnSnapshots,
    blockShell,
    blockRow,
  };
}

afterEach(() => {
  document.body.replaceChildren();
});

test.each([1, 200])("reads the shared shell and row once per pass across %i columns", (count) => {
  const { sideColumnSnapshots, context, blockShell, blockRow } = createSideLayoutFixture(count);
  for (const pass of [1, 2]) {
    const positionedItems = measureSideColumnLayout(sideColumnSnapshots, context);
    expect(positionedItems.map(({ top }) => top)).toEqual(Array(count).fill(80));
    expect(blockShell.getBoundingClientRect).toHaveBeenCalledTimes(pass);
    expect(blockRow.getBoundingClientRect).toHaveBeenCalledTimes(pass);
  }
  blockShell.remove();
  expect(measureSideColumnLayout(sideColumnSnapshots, context).length).toBe(0);
  context.editorSurface.append(blockShell);
  expect(measureSideColumnLayout(sideColumnSnapshots, context).length).toBe(count);
});

test("reserves shared overflow once and restores authored styles on removal and teardown", () => {
  const { sideColumnSnapshots, context, blockShell } = createSideLayoutFixture(2);
  blockShell.style.setProperty("margin-bottom", "3px", "important");
  context.layoutContainer.style.minHeight = "2em";
  const columnSpacing = new SideColumnSpacing(context.layoutContainer);
  const positionedItems = measureSideColumnLayout(sideColumnSnapshots, context);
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
  const { sideColumnSnapshots, context, blockShell } = createSideLayoutFixture(2);
  context.sideColumnLayouts.set("0", {
    alignment: "top",
    spacing: "flow",
    gap: 8,
    overlap: "down",
  });
  context.sideItemElements.get("1")!.style.position = "static";
  const positionedItems = measureSideColumnLayout(sideColumnSnapshots, context);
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
    const { sideColumnSnapshots, context, blockShell } = createSideLayoutFixture(1);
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
    sideColumnSnapshots[0]!.items.push({ id: "second", blockAnchorId: "next", content: null });
    context.sideColumnLayouts.set("0", { alignment: "top", spacing: "reserve", gap: 0, overlap });
    const positionedItems = measureSideColumnLayout(sideColumnSnapshots, context);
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

test("disposing a replaced observer again preserves the current container height", () => {
  const { sideColumnSnapshots, context } = createSideLayoutFixture(1);
  const { style } = context.layoutContainer;
  style.minHeight = "2em";
  const originalResizeObserver = globalThis.ResizeObserver;
  globalThis.ResizeObserver = jest.fn().mockImplementation(() => ({
    observe: jest.fn(),
    unobserve: jest.fn(),
    disconnect: jest.fn(),
  }));
  try {
    const first = observeSideColumnLayout(sideColumnSnapshots, context, jest.fn());
    first.dispose();
    expect(style.minHeight).toBe("2em");
    const second = observeSideColumnLayout(sideColumnSnapshots, context, jest.fn());
    try {
      expect(style.minHeight).toBe("130px");
      first.dispose();
      expect(style.minHeight).toBe("130px");
    } finally {
      second.dispose();
    }
    expect(style.minHeight).toBe("2em");
  } finally {
    globalThis.ResizeObserver = originalResizeObserver;
  }
});

test("coalesces requests, cancels pending work and restores styles on disposal or failure", () => {
  const { sideColumnSnapshots, context, blockShell } = createSideLayoutFixture(1);
  const originalResizeObserver = globalThis.ResizeObserver;
  const disconnect = jest.fn();
  const requestFrame = jest.spyOn(window, "requestAnimationFrame").mockReturnValue(1);
  const cancelFrame = jest.spyOn(window, "cancelAnimationFrame");
  globalThis.ResizeObserver = jest.fn().mockImplementation(() => ({
    observe: jest.fn(),
    unobserve: jest.fn(),
    disconnect,
  }));
  try {
    const onLayout = jest.fn();
    const observer = observeSideColumnLayout(sideColumnSnapshots, context, onLayout);
    expect(onLayout).toHaveBeenCalledWith(new Map([["0", 80]]));
    expect(blockShell.style.marginBottom).toBe("50px");
    // Settle the initial margin adjustment before testing requests from the view.
    requestFrame.mock.calls[0][0](0);
    requestFrame.mockClear();
    observer.scheduleLayoutUpdate();
    const rules = context.sideColumnLayouts.get("0")!;
    context.sideColumnLayouts.set("0", { ...rules, alignment: "before" });
    observer.scheduleLayoutUpdate();
    expect(requestFrame).toHaveBeenCalledTimes(1);
    requestFrame.mock.calls[0][0](16);
    expect(onLayout).toHaveBeenCalledTimes(3);
    expect(onLayout).toHaveBeenLastCalledWith(new Map([["0", -30]]));
    expect(blockShell.style.marginTop).toBe("50px");
    observer.dispose();
    observer.scheduleLayoutUpdate();
    expect(requestFrame).toHaveBeenCalledTimes(2);
    expect(cancelFrame).toHaveBeenCalledTimes(1);
    expect(blockShell.style.marginTop).toBe("");
    expect(blockShell.style.marginBottom).toBe("");
    expect(() =>
      observeSideColumnLayout(sideColumnSnapshots, context, () => {
        throw new Error("publication failed");
      }),
    ).toThrow("publication failed");
    expect(blockShell.style.marginTop).toBe("");
    expect(blockShell.style.marginBottom).toBe("");
    expect(context.layoutContainer.style.minHeight).toBe("");
    expect(disconnect).toHaveBeenCalledTimes(2);
  } finally {
    requestFrame.mockRestore();
    cancelFrame.mockRestore();
    globalThis.ResizeObserver = originalResizeObserver;
  }
});
