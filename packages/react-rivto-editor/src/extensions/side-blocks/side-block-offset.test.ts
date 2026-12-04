import { sideBlocksExtension } from "./side-blocks";

test.each([
  ["left", Number.NaN],
  ["right", Number.POSITIVE_INFINITY],
] as const)("rejects a non-finite %s side-block offset", (placement, offset) => {
  expect(() =>
    sideBlocksExtension({
      renderers: {},
      layout: { [placement]: { offset } },
    }),
  ).toThrow(`${placement} offset must be a finite number of CSS pixels`);
});

test("accepts zero and negative side-block offsets independently", () => {
  expect(() =>
    sideBlocksExtension({
      renderers: {},
      layout: {
        left: { offset: 0 },
        right: { offset: -12 },
      },
    }),
  ).not.toThrow();
});
