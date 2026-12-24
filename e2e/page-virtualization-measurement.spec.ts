import { expect, test, type Page } from "@playwright/test";

/**
 * Waits for the wheel input and subsequent layout of newly mounted roots.
 *
 * @param page - Demo with the pointer over the document.
 * @param delta - Signed vertical wheel distance in CSS pixels.
 * @returns Resolves after the scroll event and three rendering opportunities.
 */
async function scrollPage(page: Page, delta: number): Promise<void> {
  await Promise.all([
    page.evaluate(async () => {
      await new Promise((resolve) => window.addEventListener("scroll", resolve, { once: true }));
      for (let frame = 0; frame < 3; frame++) {
        await new Promise(requestAnimationFrame);
      }
    }),
    page.mouse.wheel(0, delta),
  ]);
}

test("keeps the wheel distance when scrolling back through virtualized Markdown", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1360, height: 840 });
  await page.goto("/?repeat=12");
  await page.getByRole("checkbox", { name: "Virtualize page", exact: true }).check();
  await expect(page.locator('.page-surface > [data-virtualized="true"]').first()).toBeVisible();
  await page.mouse.move(640, 415);
  for (let step = 0; step < 12; step++) {
    await scrollPage(page, 550);
  }
  for (let step = 0; step < 12; step++) {
    // Measure the same visible root across the input. Its document offset can
    // change while the virtualizer replaces estimates above the viewport.
    const anchor = await page.evaluateHandle(() => {
      const root = document.elementFromPoint(580, 420)!.closest("[data-virtual-block-id]")!;
      return { root, top: root.getBoundingClientRect().top };
    });
    await scrollPage(page, -185);
    const distance = await anchor.evaluate(
      ({ root, top }) => root.getBoundingClientRect().top - top,
    );
    await anchor.dispose();
    expect(Math.abs(distance - 185)).toBeLessThan(2);
  }
});

for (const enabled of [false, true]) {
  test(`keeps visible content anchored when a root above grows on the way up, virtualized=${enabled}`, async ({
    page,
  }) => {
    await page.goto("/?repeat=12");
    const toggle = page.getByRole("checkbox", { name: "Virtualize page", exact: true });
    await toggle.setChecked(enabled);
    const tree = page.locator('[data-journal-document="today"] .rivto-virtual-tree').first();
    await expect(tree).toHaveAttribute("data-virtualized", String(enabled));
    await page.mouse.move(640, 360);
    for (let step = 0; step < 6; step++) {
      await scrollPage(page, 800);
    }
    await scrollPage(page, -100);
    const drift = await tree.evaluate(async (host) => {
      const roots = Array.from(host.querySelectorAll<HTMLElement>("[data-virtual-block-id]"));
      const above = roots.filter((root) => root.getBoundingClientRect().bottom < 0).at(-1)!;
      const visible = roots.find((root) => root.getBoundingClientRect().top > 0)!;
      const before = visible.getBoundingClientRect().top;
      above.style.paddingTop = "80px";
      for (let frame = 0; frame < 3; frame++) {
        await new Promise(requestAnimationFrame);
      }
      return visible.getBoundingClientRect().top - before;
    });
    expect(Math.abs(drift)).toBeLessThan(2);
  });
}

test("Page observes the window scroll offset only while windowing is active", async ({ page }) => {
  await page.addInitScript(() => {
    const listeners = new Set<EventListenerOrEventListenerObject>();
    const count = () => listeners.size;
    Object.assign(window, { passiveWindowScrollListeners: count });
    const add = window.addEventListener.bind(window);
    const remove = window.removeEventListener.bind(window);
    window.addEventListener = (type, listener, options) => {
      if (type === "scroll" && typeof options === "object" && options.passive && !options.capture) {
        listeners.add(listener);
      }
      add(type, listener, options);
    };
    window.removeEventListener = (type, listener, options) => {
      if (type === "scroll" && !(typeof options === "object" ? options.capture : options)) {
        listeners.delete(listener);
      }
      remove(type, listener, options);
    };
  });
  await page.goto("/?repeat=0");
  const tree = page.locator('[data-journal-document="today"] [data-virtualized]').first();
  const toggle = page.getByRole("checkbox", { name: "Virtualize page", exact: true });
  const listenerCount = () =>
    page.evaluate(() =>
      (
        window as unknown as { passiveWindowScrollListeners: () => number }
      ).passiveWindowScrollListeners(),
    );
  await expect(tree).toHaveAttribute("data-virtualized", "false");
  const before = await listenerCount();
  await toggle.check();
  await expect(tree).toHaveAttribute("data-virtualized", "true");
  await expect.poll(listenerCount).toBeGreaterThan(before);
  await toggle.uncheck();
  await expect(tree).toHaveAttribute("data-virtualized", "false");
  await expect.poll(listenerCount).toBe(before);
});

for (const repeat of [0, 200]) {
  test(`does not measure root wrappers when Page windowing is disabled, repeat=${repeat}`, async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const state = window as unknown as { rootMeasurements: number };
      state.rootMeasurements = 0;
      const observe = ResizeObserver.prototype.observe;
      ResizeObserver.prototype.observe = function (target, options) {
        if (target.classList.contains("rivto-virtual-root")) {
          state.rootMeasurements += 1;
        }
        return observe.call(this, target, options);
      };
    });
    await page.goto(`/?repeat=${repeat}`);
    const roots = page.locator('[data-journal-document="today"] .rivto-virtual-root');
    await expect(roots.first()).toBeVisible();
    if (repeat > 0) {
      expect(await roots.count()).toBeGreaterThan(200);
    }
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    expect(
      await page.evaluate(
        () => (window as unknown as { rootMeasurements: number }).rootMeasurements,
      ),
    ).toBe(0);
  });
}
