import { getEditorSideConnectorPath, getEditorSideTops } from "../geometry";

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

test("uses centered downward layout by default without coupling side columns", () => {
  const tops = getEditorSideTops([
    { id: "tall", placement: "left", top: 0, bottom: 20, height: 60 },
    { id: "right", placement: "right", top: 0, bottom: 20, height: 20 },
    { id: "later", placement: "left", top: 20, bottom: 40, height: 20 },
  ]);

  expect(tops.get("tall")).toBe(-20);
  expect(tops.get("right")).toBe(0);
  expect(tops.get("later")).toBe(48);
});

test("shares one downward position across every layer of an item", () => {
  const anchor = { placement: "right", top: 0, bottom: 20, height: 20 } as const;
  const tops = getEditorSideTops([
    { ...anchor, id: "first", layers: ["discussion"], height: 60 },
    { ...anchor, id: "independent", layers: ["notes"] },
    { ...anchor, id: "shared", layers: ["notes", "discussion"] },
    { ...anchor, id: "last", layers: ["notes"] },
    { ...anchor, id: "default" },
  ]);
  expect([...tops]).toEqual([
    ["first", -20],
    ["independent", 0],
    ["shared", 48],
    ["last", 76],
    ["default", 0],
  ]);
});

test("full-width items avoid both sides only in their shared layers", () => {
  const anchor = { top: 0, bottom: 20, height: 20 };
  const tops = getEditorSideTops([
    { ...anchor, placement: "left", id: "left", layers: ["shared"], height: 60 },
    { ...anchor, placement: "right", id: "right", layers: ["shared"] },
    { ...anchor, placement: "full", id: "full", layers: ["shared"] },
    { ...anchor, placement: "right", id: "later", layers: ["shared"] },
    { ...anchor, placement: "right", id: "independent", layers: ["independent"] },
  ]);
  expect([...tops]).toEqual([
    ["left", -20],
    ["right", 0],
    ["full", 48],
    ["later", 76],
    ["independent", 0],
  ]);
});

test("uses downward placement when visible registrations assign layers", () => {
  const anchor = { placement: "right", top: 0, bottom: 20, height: 20 } as const;
  const tops = getEditorSideTops(
    [
      { ...anchor, id: "first", layers: ["notes"] },
      { ...anchor, id: "second", layers: ["notes"] },
    ],
    { right: { overlap: "uniform" } },
  );
  expect([...tops.values()]).toEqual([0, 28]);
});

test("applies alignment and overlap independently to each side", () => {
  const tops = getEditorSideTops(
    [
      { id: "left-first", placement: "left", top: 10, bottom: 30, height: 20 },
      { id: "right-first", placement: "right", top: 10, bottom: 30, height: 20 },
      { id: "left-second", placement: "left", top: 10, bottom: 30, height: 20 },
      { id: "right-second", placement: "right", top: 10, bottom: 30, height: 20 },
    ],
    {
      left: { alignment: "top", overlap: "uniform" },
      right: { alignment: "center", overlap: "down" },
    },
  );

  expect(tops.get("left-first")).toBe(-4);
  expect(tops.get("right-first")).toBe(10);
  expect(tops.get("left-second")).toBe(24);
  expect(tops.get("right-second")).toBe(38);
});

test("uniform layout shares displacement across unequal cards and leaves other groups put", () => {
  const tops = getEditorSideTops(
    [
      { id: "first", placement: "left", top: 0, bottom: 20, height: 20 },
      { id: "second", placement: "left", top: 10, bottom: 30, height: 10 },
      { id: "isolated", placement: "left", top: 95, bottom: 115, height: 10 },
    ],
    { left: { overlap: "uniform" } },
  );

  expect(tops.get("first")).toBe(-6.5);
  expect(tops.get("second")).toBe(21.5);
  expect(tops.get("isolated")).toBe(100);
});

test("uniform layout merges a later conflicting group into the preceding group", () => {
  const tops = getEditorSideTops(
    [
      { id: "first", placement: "left", top: 0, bottom: 10, height: 10 },
      { id: "second", placement: "left", top: 15, bottom: 25, height: 10 },
      { id: "third", placement: "left", top: 16, bottom: 26, height: 10 },
    ],
    { left: { overlap: "uniform" } },
  );

  expect(tops.get("first")).toBeCloseTo(-23 / 3);
  expect(tops.get("second")).toBeCloseTo(31 / 3);
  expect(tops.get("third")).toBeCloseTo(85 / 3);
});

test("full-width items follow prior cards and bound later groups in both columns", () => {
  const tops = getEditorSideTops(
    [
      { id: "prior", placement: "left", top: 0, bottom: 20, height: 60 },
      { id: "full", placement: "full", top: 30, bottom: 40, height: 15 },
      { id: "later-left", placement: "left", top: 50, bottom: 70, height: 40 },
      { id: "later-right", placement: "right", top: 80, bottom: 100, height: 20 },
    ],
    { left: { overlap: "uniform" }, right: { overlap: "uniform" } },
  );

  expect(tops.get("prior")).toBe(-20);
  expect(tops.get("full")).toBe(48);
  expect(tops.get("later-left")).toBe(71);
  expect(tops.get("later-right")).toBe(80);
});

test("handles long conflict groups without recursive layout", () => {
  const items = Array.from({ length: 5_000 }, (_, index) => ({
    id: `${index}`,
    placement: "left" as const,
    top: 0,
    bottom: 10,
    height: 10,
  }));

  const tops = getEditorSideTops(items, { left: { overlap: "uniform" } });

  expect(tops.size).toBe(items.length);
  expect(tops.get("0")).toBe(-44_991);
  expect(tops.get("4999")).toBe(44_991);
});
