/** Connector modes and wire endpoints between anchor rows and side notes. */
import { expect, test, type Locator } from "@playwright/test";
import { addSideBlock, deleteSideCard } from "../../fixtures/side-blocks/gestures";
import type { SideBlockDemoWindow } from "../../fixtures/side-blocks/demo-window";

/**
 * Reads every connector start in viewport coordinates.
 *
 * @param path - Live SVG path for the selected connector mode.
 * @returns Resolves to the current path starts in rendered order.
 */
function readStarts(path: Locator) {
  return path.evaluate((element: SVGPathElement) => {
    const matrix = element.getScreenCTM()!;
    return [...(element.getAttribute("d") ?? "").matchAll(/M ([\d.-]+) ([\d.-]+)/g)].map(
      (match) => {
        const x = Number(match[1]);
        const y = Number(match[2]);
        return {
          x: x * matrix.a + y * matrix.c + matrix.e,
          y: x * matrix.b + y * matrix.d + matrix.f,
        };
      },
    );
  });
}

/**
 * Compares current starts with expected viewport points at pixel precision.
 *
 * @param path - Connector path to sample on each poll.
 * @param expected - Ordered viewport endpoints for the selected mode.
 * @returns Resolves to the connector count and rounded distances from the expected points.
 */
async function distancesFrom(
  path: Locator,
  expected: readonly { readonly x: number; readonly y: number }[],
) {
  const starts = await readStarts(path);
  return {
    count: starts.length,
    distances: starts.map((start, index) => {
      const target = expected[index];
      return target ? Math.round(Math.hypot(start.x - target.x, start.y - target.y)) : Infinity;
    }),
  };
}

/**
 * Cycles the connector modes using the same two card rectangles for each comparison.
 *
 * @param cards - Two stacked left cards in rendering order.
 * @param select - Demo control for changing the wire mode.
 * @param path - Live SVG path that disappears when wiring is disabled.
 * @returns Resolves after checking the start points and restoring first-card mode.
 * @throws If a mode fails to produce its expected paths.
 */
async function expectWireModes(cards: Locator, select: Locator, path: Locator): Promise<void> {
  const boxes = await cards.evaluateAll((elements) =>
    elements.map((element) => element.getBoundingClientRect().toJSON()),
  );
  const firstStart = { x: boxes[0]!.right, y: (boxes[0]!.top + boxes[0]!.bottom) / 2 };
  const secondStart = { x: boxes[1]!.right, y: (boxes[1]!.top + boxes[1]!.bottom) / 2 };
  const centerStart = { x: boxes[0]!.right, y: (boxes[0]!.top + boxes[1]!.bottom) / 2 };
  await expect(select).toHaveValue("first");
  await expect.poll(() => distancesFrom(path, [firstStart])).toEqual({ count: 1, distances: [0] });
  await select.selectOption("all");
  await expect
    .poll(() => distancesFrom(path, [firstStart, secondStart]))
    .toEqual({
      count: 2,
      distances: [0, 0],
    });
  await select.selectOption("none");
  await expect(path).toHaveCount(0);
  await select.selectOption("center");
  await expect.poll(() => distancesFrom(path, [centerStart])).toEqual({ count: 1, distances: [0] });
  await select.selectOption("first");
  await expect.poll(() => distancesFrom(path, [firstStart])).toEqual({ count: 1, distances: [0] });
}

test("switches side-block wires in place without losing edits or undo", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const today = page.locator('[data-journal-document="today"]');
  const side = today.locator('[data-side-block-placement="left"]').first();
  await addSideBlock(page, side);
  const cards = side.locator("[data-side-block-card]");
  await expect(cards).toHaveCount(2);
  const edited = cards.nth(1).getByRole("textbox", { name: "Markdown block content" });
  await edited.fill("Wire mode edit");
  const retainedInput = await edited.elementHandle();
  const identity = await page.evaluateHandle(() => {
    const demo = (window as SideBlockDemoWindow).__rivtoDemo;
    return {
      document: demo.editor.getDocument(),
      editor: demo.reactEditor,
      panel: demo.reactEditor.panels.getDefault(),
    };
  });
  const select = today.getByRole("combobox", { name: "Side block wires" });
  const path = side.locator("[data-side-block-connector] path");
  await expectWireModes(cards, select, path);
  await expect(edited).toHaveText("Wire mode edit");
  expect(
    await identity.evaluate((before) => {
      const demo = (window as SideBlockDemoWindow).__rivtoDemo;
      return (
        before.document === demo.editor.getDocument() &&
        before.editor === demo.reactEditor &&
        before.panel === demo.reactEditor.panels.getDefault()
      );
    }),
  ).toBe(true);
  expect(await retainedInput?.evaluate((input) => input.isConnected)).toBe(true);
  await edited.focus();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(edited).toHaveText("");
});

test("connects the first side card by default and follows its replacement", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const today = page.locator('[data-journal-document="today"]');
  for (const placement of ["left", "right"]) {
    const side = today.locator(`[data-side-block-placement="${placement}"]`).first();
    await addSideBlock(page, side);
    const cards = side.locator("[data-side-block-card]");
    await expect(cards).toHaveCount(2);
    const path = side.locator("[data-side-block-connector] path");
    /**
     * Checks the sole connector against the current page-facing center of one card.
     *
     * @param card - Card expected to own the connector after the latest layout pass.
     * @returns Whether the path has one curve starting at the expected viewport point.
     */
    const matchesCard = async (card: Locator) => {
      const start = await path.evaluate((element) => {
        const match = element.getAttribute("d")?.match(/^M ([\d.-]+) ([\d.-]+)/);
        return match ? { x: Number(match[1]), y: Number(match[2]) } : undefined;
      });
      const sideBox = await side.boundingBox();
      const cardBox = await card.boundingBox();
      return (
        !!start &&
        !!sideBox &&
        !!cardBox &&
        Math.abs(
          start.x + sideBox.x - (placement === "left" ? cardBox.x + cardBox.width : cardBox.x),
        ) < 2 &&
        Math.abs(start.y + sideBox.y - cardBox.y - cardBox.height / 2) < 2 &&
        ((await path.getAttribute("d"))?.match(/M /g) ?? []).length === 1
      );
    };
    await expect.poll(() => matchesCard(cards.first())).toBe(true);
    await deleteSideCard(page, side.locator("[data-side-block-card]").first());
    await expect(cards).toHaveCount(1);
    await expect.poll(() => matchesCard(cards.first())).toBe(true);
  }
});

test("connects side notes to the nearest edge of their anchor", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const today = page.locator('[data-journal-document="today"]');
  const anchor = today.locator("[data-block-id]").first();
  const row = anchor.locator(":scope > .rivto-block-row");
  for (const placement of ["left", "right"]) {
    const side = today.locator(`[data-side-block-placement="${placement}"]`).first();
    const connector = side.locator("[data-side-block-connector]");
    const path = connector.locator("path");
    await expect(connector).toBeVisible();
    await expect(path).toHaveCount(1);
    await expect
      .poll(async () => {
        const endpoint = await path.evaluate((element: SVGPathElement) => {
          const point = element.getPointAtLength(element.getTotalLength());
          const matrix = element.getScreenCTM()!;
          return {
            x: point.x * matrix.a + point.y * matrix.c + matrix.e,
            y: point.x * matrix.b + point.y * matrix.d + matrix.f,
          };
        });
        const box = await row.boundingBox();
        return box
          ? Math.hypot(
              endpoint.x - (placement === "left" ? box.x : box.x + box.width),
              endpoint.y - box.y - box.height / 2,
            )
          : Infinity;
      })
      .toBeLessThan(2);
  }
});
