/** Layout attachment, delayed wrapper registration and cleanup across Page commits. */
import type { SideColumnLayout } from "../../../layout";
import { SideColumnLayoutController } from "../side-column-layout-controller";

const items = [
  { id: "a", blockAnchorId: "block" },
  { id: "b", blockAnchorId: "block" },
];
const rules: SideColumnLayout = { alignment: "top", gap: 8, overlap: "down", spacing: "flow" };
const originalResizeObserver = globalThis.ResizeObserver;
const disconnect = jest.fn();

beforeEach(() => {
  globalThis.ResizeObserver = jest.fn().mockImplementation(() => ({
    observe: jest.fn(),
    unobserve: jest.fn(),
    disconnect,
  }));
});

afterEach(() => {
  globalThis.ResizeObserver = originalResizeObserver;
  jest.restoreAllMocks();
  disconnect.mockClear();
});

/**
 * Supplies a Page with a single zero-height block so the gap alone separates wrappers.
 *
 * @returns A detached layout controller, its positioning elements and a lookup for the block.
 */
function createPage() {
  const layoutController = new SideColumnLayoutController();
  const container = document.createElement("div");
  const surface = document.createElement("main");
  const block = document.createElement("p");
  const regions = { get: jest.fn(() => block) };
  container.append(surface);
  surface.append(block);
  return { layoutController, container, surface, regions };
}

test("starts with either registration order and releases observation with the last item", () => {
  const { layoutController, container, surface, regions } = createPage();
  const { registerColumnLayout, registerItemElement } = layoutController;
  const detach = layoutController.attachToEditor(container, surface, regions);
  const item = document.createElement("div");
  const remove = registerItemElement("a", item);
  expect(ResizeObserver).not.toHaveBeenCalled();
  registerColumnLayout("notes", rules, items);
  expect(item.style.top).toBe("0px");
  expect(ResizeObserver).toHaveBeenCalledTimes(1);
  remove();
  expect(disconnect).toHaveBeenCalledTimes(1);

  // React can replay the layout effect with the same DOM wrapper.
  registerItemElement("a", item);
  remove();
  expect(ResizeObserver).toHaveBeenCalledTimes(2);
  expect(disconnect).toHaveBeenCalledTimes(1);
  detach();
  expect(disconnect).toHaveBeenCalledTimes(2);
});

test("measures replacement rules and wrappers in one frame despite stale disposers", () => {
  const { layoutController, container, surface, regions } = createPage();
  const frame = jest.spyOn(window, "requestAnimationFrame").mockReturnValue(1);
  const releaseRules = layoutController.registerColumnLayout("notes", rules, items);
  const oldItem = document.createElement("div");
  const releaseItem = layoutController.registerItemElement("b", oldItem);
  layoutController.registerItemElement("a", document.createElement("div"));
  const detach = layoutController.attachToEditor(container, surface, regions);
  expect(oldItem.style.top).toBe("8px");

  const replacement = document.createElement("div");
  layoutController.registerItemElement("b", replacement);
  layoutController.registerColumnLayout("notes", { ...rules, gap: 14 }, items);
  releaseItem();
  releaseRules();
  expect(frame).toHaveBeenCalledTimes(1);
  frame.mock.calls[0][0](16);
  expect(replacement.style.top).toBe("14px");
  expect(oldItem.style.top).toBe("8px");
  expect(ResizeObserver).toHaveBeenCalledTimes(1);
  detach();
});

test("replaces the editor attachment and hides mounted items until the surface returns", () => {
  const { layoutController, container, surface, regions } = createPage();
  const item = document.createElement("div");
  layoutController.registerColumnLayout("notes", rules, items);
  layoutController.registerItemElement("a", item);
  const first = layoutController.attachToEditor(container, surface, regions);
  expect(item.style.visibility).toBe("visible");
  const second = layoutController.attachToEditor(container, surface, regions);
  first();
  expect(disconnect).toHaveBeenCalledTimes(1);
  expect(item.style.top).toBe("0px");
  expect(item.hasAttribute("inert")).toBe(false);

  layoutController.attachToEditor(container, null, regions);
  expect(disconnect).toHaveBeenCalledTimes(2);
  expect(item.style.visibility).toBe("hidden");
  expect(item.style.top).toBe("");
  expect(item.hasAttribute("inert")).toBe(true);
  const last = layoutController.attachToEditor(container, surface, regions);
  second();
  expect(disconnect).toHaveBeenCalledTimes(2);
  expect(item.style.visibility).toBe("visible");
  last();
  last();
  expect(disconnect).toHaveBeenCalledTimes(3);
});

test("uses each column's current item order and anchors while keeping the editor attached", () => {
  const { layoutController, container, surface, regions } = createPage();
  const frame = jest.spyOn(window, "requestAnimationFrame").mockReturnValue(1);
  const first = document.createElement("div");
  const second = document.createElement("div");
  layoutController.registerItemElement("b", second);
  layoutController.registerItemElement("a", first);
  const remove = layoutController.registerColumnLayout("notes", rules, items);
  const detach = layoutController.attachToEditor(container, surface, regions);
  expect(first.style.top).toBe("0px");
  expect(second.style.top).toBe("8px");

  const reordered = [
    { id: "b", blockAnchorId: "other" },
    { id: "missing", blockAnchorId: "skipped" },
    { id: "a", blockAnchorId: "other" },
  ];
  layoutController.registerColumnLayout("notes", rules, reordered);
  remove();
  regions.get.mockClear();
  frame.mock.calls[0][0](0);
  expect(regions.get).toHaveBeenCalledTimes(2);
  expect(regions.get).toHaveBeenCalledWith("other", "shell", surface);
  expect(second.style.top).toBe("0px");
  expect(first.style.top).toBe("8px");

  layoutController.registerColumnLayout("notes", rules, []);
  frame.mock.calls[1][0](16);
  expect(first.hasAttribute("inert")).toBe(true);
  expect(second.style.visibility).toBe("hidden");
  expect(ResizeObserver).toHaveBeenCalledTimes(1);
  expect(disconnect).not.toHaveBeenCalled();
  detach();
});

test("a failed attachment cannot restart until another commit supplies a surface", () => {
  const { layoutController, container, surface, regions } = createPage();
  const item = document.createElement("div");
  layoutController.registerColumnLayout("notes", rules, items);
  layoutController.registerItemElement("a", item);
  regions.get.mockImplementationOnce(() => {
    throw new Error("Missing lookup");
  });
  expect(() => layoutController.attachToEditor(container, surface, regions)).toThrow(
    "Missing lookup",
  );
  expect(disconnect).toHaveBeenCalledTimes(1);
  layoutController.registerItemElement("b", document.createElement("div"));
  expect(ResizeObserver).toHaveBeenCalledTimes(1);
  const detach = layoutController.attachToEditor(container, surface, regions);
  expect(item.style.top).toBe("0px");
  detach();
});

test("a failed first item leaves no wrapper registered for the next measurement", () => {
  const { layoutController, container, surface, regions } = createPage();
  const detach = layoutController.attachToEditor(container, surface, regions);
  layoutController.registerColumnLayout("notes", rules, items);
  regions.get.mockImplementationOnce(() => {
    throw new Error("Missing lookup");
  });
  expect(() => layoutController.registerItemElement("a", document.createElement("div"))).toThrow(
    "Missing lookup",
  );
  expect(disconnect).toHaveBeenCalledTimes(1);
  const item = document.createElement("div");
  layoutController.registerItemElement("b", item);
  expect(item.style.top).toBe("0px");
  detach();
});
