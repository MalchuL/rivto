/** Browser geometry of the anchored bridge with only the package stylesheet. */
import { expect, test } from "@playwright/test";

test("keeps an unplaced note measurable without adding scroll space or accepting focus", async ({
  page,
}) => {
  await page.goto("/");
  await page.locator("style[data-demo-chrome]").evaluate((element) => element.remove());
  await page.evaluate(() => {
    // Match the anchored bridge's DOM while the editor omits the note's block.
    // The control explicitly overrides inherited visibility and pointer events.
    const scroller = document.createElement("div");
    scroller.style.cssText = "width: 800px; height: 120px; overflow: auto";
    scroller.innerHTML = `
      <div data-side-layout>
        <div data-side-layout-content>Editor</div>
        <div data-side-column="notes" style="width: 25%">
          <div data-side-layout-item-id="note" inert>
            <input style="display: block; height: 900px; box-sizing: border-box;
                          visibility: visible; pointer-events: auto">
          </div>
        </div>
      </div>`;
    document.body.prepend(scroller);
    scroller.querySelector("input")!.focus();
  });
  const layout = page.locator("[data-side-layout]");
  const column = layout.locator("[data-side-column]");
  const frame = column.locator("[data-side-layout-item-id]");
  await expect(layout).toHaveCSS("position", "relative");
  await expect(column).toHaveCSS("position", "absolute");
  await expect(column).toHaveCSS("width", "200px");
  await expect(frame).toHaveCSS("position", "absolute");
  await expect(frame.locator("input")).not.toBeFocused();
  await expect(frame).toHaveCSS("opacity", "0");
  await expect(frame).toHaveCSS("height", "900px");
  expect(await layout.evaluate((element) => element.parentElement!.scrollHeight)).toBe(120);
});
