import { assertEditorSideLayoutOptions, getEditorSideOffset } from "../editor-side-offset";

test.each([
  ["left", Number.NaN],
  ["right", Number.POSITIVE_INFINITY],
] as const)("rejects a non-finite %s side-block offset", (placement, offset) => {
  expect(() => assertEditorSideLayoutOptions({ [placement]: { offset } })).toThrow(
    `${placement} offset must be a finite number of CSS pixels`,
  );
});

test("accepts zero and negative side-block offsets independently", () => {
  expect(() =>
    assertEditorSideLayoutOptions({
      left: { offset: 0 },
      right: { offset: -12 },
    }),
  ).not.toThrow();
});

test("resolves type offsets before side offsets and leaves full-width items unshifted", () => {
  const layout = {
    left: { offset: 16 },
    right: { offset: 24 },
  };
  expect(getEditorSideOffset("right", 0, layout)).toBe(0);
  expect(getEditorSideOffset("left", -8, layout)).toBe(-8);
  expect(getEditorSideOffset("right", undefined, layout)).toBe(24);
  expect(getEditorSideOffset("full", 0, layout)).toBeUndefined();
  expect(getEditorSideOffset("left", undefined)).toBeUndefined();
});
