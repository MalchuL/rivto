/** Shared geometry reads and virtual sibling identity in a single Page occurrence. */
import { SideLayoutController } from "../../../side-layout-controller";
import { blockBoundaryAfter } from "../block-boundary";
import { measureEditorSideLayout } from "../measure-editor-side-layout";

test.each([1, 200])("measures a row and subtree once per pass across %i columns", (count) => {
  const container = document.createElement("div");
  const surface = document.createElement("div");
  surface.dataset.rivtoBlockEditor = "";
  surface.innerHTML = '<div data-block-id="shared"><div class="rivto-block-row"></div></div>';
  const anchor = surface.querySelector<HTMLElement>("[data-block-id]")!;
  const row = anchor.querySelector<HTMLElement>(".rivto-block-row")!;
  const shellReads = jest.spyOn(anchor, "getBoundingClientRect");
  const rowReads = jest.spyOn(row, "getBoundingClientRect");
  const context = { surface, container, anchors: new Map([["shared", anchor]]) };
  const layer = document.createElement("div");
  container.append(surface, layer);
  const controller = new SideLayoutController();
  for (let index = 0; index < count; index++) {
    const column = controller.addColumn({ position: "center", alignment: "after" });
    for (const text of ["First", "Second"]) {
      const item = document.createElement("div");
      item.dataset.sideLayoutItemId = column.append("shared", text);
      layer.append(item);
    }
  }
  for (const pass of [1, 2]) {
    const layout = measureEditorSideLayout(controller.snapshot, context);
    expect(layout.measured).toHaveLength(2 * count);
    expect(shellReads).toHaveBeenCalledTimes(pass);
    expect(rowReads).toHaveBeenCalledTimes(pass);
  }
  controller.destroy();
});

test("shares a final leaf boundary only across consecutive mounted root indices", () => {
  const tree = document.createElement("div");
  tree.innerHTML = `
    <div><div data-index="2" data-virtual-block-id="a">
      <div data-block-id="a">
        <div class="rivto-block-outline"><div data-block-id="leaf"></div></div>
      </div>
    </div></div>
    <div><div data-index="3" data-virtual-block-id="b"><div data-block-id="b"></div></div></div>
  `;
  const parent = tree.querySelector<HTMLElement>('[data-block-id="a"]')!;
  const leaf = tree.querySelector<HTMLElement>('[data-block-id="leaf"]')!;
  const next = tree.querySelector<HTMLElement>('[data-block-id="b"]')!;
  expect(blockBoundaryAfter(leaf)).toEqual({ after: parent, before: next });
  next.parentElement!.dataset.index = "7";
  expect(blockBoundaryAfter(leaf)).toEqual({ after: parent });
});

test.each(["left", "right"] as const)(
  "limits plain %s content only by available viewport space",
  (position) => {
    const container = document.createElement("div");
    const surface = document.createElement("div");
    surface.dataset.rivtoBlockEditor = "";
    surface.innerHTML = '<div data-block-id="a"><div class="rivto-block-row"></div></div>';
    const anchor = surface.querySelector<HTMLElement>("[data-block-id]")!;
    const context = { surface, container, anchors: new Map([["a", anchor]]) };
    const layer = document.createElement("div");
    const item = document.createElement("div");
    layer.append(item);
    container.append(surface, layer);
    const controller = new SideLayoutController();
    const column = controller.addColumn({ position, width: 1030 });
    const id = column.append("a", "Plain content");
    item.dataset.sideLayoutItemId = id;
    const rect = jest.spyOn(item, "getBoundingClientRect");
    for (const available of [1030, 100, 0, -10]) {
      const left = position === "right" ? window.innerWidth - available : available - 1030;
      rect.mockReturnValue({
        x: left,
        y: 0,
        top: 0,
        bottom: 40,
        left,
        right: left + 1030,
        width: 1030,
        height: 40,
        toJSON: jest.fn(),
      });
      const { positions } = measureEditorSideLayout(controller.snapshot, context, "none");
      expect(positions[id]?.maximumWidth).toBe(Math.max(0, available));
    }
    controller.destroy();
  },
);
