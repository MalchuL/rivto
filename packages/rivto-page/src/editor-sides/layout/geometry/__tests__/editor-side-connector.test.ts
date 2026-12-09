import { getEditorSideConnectorPath } from "../editor-side-connector";

const connectorGeometry = {
  anchor: { left: 200, right: 500, top: 50, bottom: 70 },
  cards: [
    { left: 20, right: 100, top: 30, bottom: 70 },
    { left: 30, right: 90, top: 100, bottom: 180 },
  ],
  item: { left: 10, right: 110, top: 20, bottom: 220 },
  anchorY: 40,
} as const;

test("connects the first card by default geometry on both physical sides", () => {
  expect(
    getEditorSideConnectorPath({ ...connectorGeometry, mode: "first", placement: "left" }),
  ).toBe("M 90 30 C 140 30, 140 40, 190 40");
  expect(
    getEditorSideConnectorPath({ ...connectorGeometry, mode: "first", placement: "right" }),
  ).toBe("M 10 30 C 250 30, 250 40, 490 40");
});

test("connects every card independently", () => {
  expect(getEditorSideConnectorPath({ ...connectorGeometry, mode: "all", placement: "left" })).toBe(
    "M 90 30 C 140 30, 140 40, 190 40 M 80 120 C 135 120, 135 40, 190 40",
  );
});

test("connects the page-facing center of unequal card union bounds", () => {
  expect(
    getEditorSideConnectorPath({ ...connectorGeometry, mode: "center", placement: "left" }),
  ).toBe("M 90 85 C 140 85, 140 40, 190 40");
  expect(
    getEditorSideConnectorPath({ ...connectorGeometry, mode: "center", placement: "right" }),
  ).toBe("M 10 85 C 250 85, 250 40, 490 40");
});

test("uses the item as the non-none empty-card fallback", () => {
  expect(
    getEditorSideConnectorPath({
      ...connectorGeometry,
      cards: [],
      mode: "first",
      placement: "left",
    }),
  ).toBe("M 100 100 C 145 100, 145 40, 190 40");
  expect(
    getEditorSideConnectorPath({
      ...connectorGeometry,
      cards: [],
      mode: "center",
      placement: "right",
    }),
  ).toBe("M 0 100 C 245 100, 245 40, 490 40");
});

test("omits connector geometry in none mode", () => {
  expect(
    getEditorSideConnectorPath({ ...connectorGeometry, mode: "none", placement: "left" }),
  ).toBeUndefined();
});
