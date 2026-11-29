import { expect, test } from "@playwright/test";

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
