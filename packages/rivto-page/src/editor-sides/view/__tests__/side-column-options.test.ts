/** Horizontal placement and validation before side items enter the DOM. */
import { createElement } from "react";
import { renderToString } from "react-dom/server.node";
import { BlockLayoutRegions } from "../../../presentation/components/block-layout/block-layout-regions";
import { TestBlockEditorAdapter } from "../../../test-utils/test-block-editor-adapter";
import { EditorSides, SideLayoutController } from "../..";
import { SideColumnItemView } from "../components/side-column-item-view";
import { SideColumnView } from "../components/side-column-view";

let controller: SideLayoutController;
let blockRegions: BlockLayoutRegions;

beforeEach(() => {
  controller = new SideLayoutController(new TestBlockEditorAdapter().blocks);
  blockRegions = new BlockLayoutRegions();
});

afterEach(() => {
  controller.destroy();
  blockRegions.destroy();
});

/**
 * Renders the registered columns before the editor surface attaches.
 *
 * @returns Markup containing the host's columns in registration order.
 * @throws RangeError if a renderer supplies invalid placement settings.
 */
function renderColumns(): string {
  return renderToString(
    createElement(EditorSides, { controller, editorSurface: null, blockRegions }),
  );
}

test("places custom and default columns together before their first items arrive", () => {
  controller.addColumn("notes", ({ bridge }) =>
    createElement(bridge.Column, {
      position: "left",
      width: 220,
      offset: 12,
      gap: 0,
      overlap: "uniform",
      className: "comments",
      style: { color: "red" },
    }),
  );
  controller.addColumn("after", ({ bridge }) =>
    createElement(bridge.Column, {
      position: "center",
      width: "75.5%",
      offset: -14,
      alignment: "after",
      spacing: "flow",
    }),
  );
  controller.addColumn("constructor");
  const host = document.createElement("div");
  host.innerHTML = renderColumns();
  const columns = Array.from(host.querySelectorAll<HTMLElement>("[data-side-column]"));
  expect(columns.map((column) => column.dataset.sideColumn)).toEqual([
    "notes",
    "after",
    "constructor",
  ]);
  const [left, center, right] = columns;
  expect(left.classList.contains("comments")).toBe(true);
  expect(left.style.color).toBe("red");
  expect(left.style.right).toBe("100%");
  expect(left.style.marginRight).toBe("12px");
  expect(left.style.width).toBe("220px");
  expect(center.style.left).toBe("50%");
  expect(center.style.marginLeft).toBe("-14px");
  expect(center.style.width).toBe("75.5%");
  // jsdom's CSS parser drops the individual translate property.
  expect(center.getAttribute("style")).toMatch(/translate:\s*-50% 0/);
  expect(right.style.left).toBe("100%");
  expect(right.style.marginLeft).toBe("0px");
  expect(right.style.width).toBe("280px");
});

test.each([
  { width: 0 },
  { width: -1 },
  { width: Infinity },
  { width: "0%" },
  { width: "-10%" },
  { width: "0x10%" },
  { offset: NaN },
  { gap: -0.5 },
  { gap: Infinity },
] as const)("rejects invalid column lengths %j", (options) => {
  controller.addColumn("notes", ({ bridge }) => createElement(bridge.Column, options));
  expect(renderColumns).toThrow(RangeError);
});

test.each(["position", "alignment", "overlap", "spacing"])("identifies an unknown %s", (field) => {
  controller.addColumn("notes", ({ bridge }) =>
    createElement(bridge.Column, { [field]: "unknown" }),
  );
  expect(renderColumns).toThrow(new RegExp(field, "i"));
});

test("explains the required context when SideColumnView renders outside a registered column", () => {
  expect(() => renderToString(createElement(SideColumnView))).toThrow(
    /SideColumnView.*EditorSides/,
  );
});

test("explains the required parent when SideColumnItemView renders outside its column", () => {
  const item = { id: "note", blockAnchorId: "block", content: "Comment" };
  expect(() => renderToString(createElement(SideColumnItemView, { item }))).toThrow(
    /SideColumnItemView.*bridge\.Column.*EditorSides/,
  );
});
