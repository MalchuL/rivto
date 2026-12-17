/** Adjacent block gaps in a partially rendered document. */
import { getBlockGapAfter } from "../block-gap";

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
  const nextBlock = tree.querySelector<HTMLElement>('[data-block-id="b"]')!;
  expect(getBlockGapAfter(leaf)).toEqual({ blockAbove: parent, blockBelow: nextBlock });
  nextBlock.parentElement!.dataset.index = "7";
  expect(getBlockGapAfter(leaf)).toEqual({ blockAbove: parent });
});
