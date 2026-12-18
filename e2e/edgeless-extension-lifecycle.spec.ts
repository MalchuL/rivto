/** Exercises installed extensions through native input on the production demo canvas. */
import { expect, test, type Locator, type Page } from "@playwright/test";
import type { ReactEditorApi, ReactEditorExtension } from "@chulane/rivto-react";

type ExtensionId = "selection.edgeless" | "movement.edgeless";

/** Class contributed by the host for the test's canvas control. */
const hostControlClass = "third-party-canvas-control";

/** Per-test handles retained in the demo tab across Playwright evaluations. */
type DemoWindow = typeof window & {
  __rivtoDemo: {
    reactEditor: ReactEditorApi;
    lifecycleExtensions?: readonly ReactEditorExtension[];
  };
  __extensionDisposers?: Partial<Record<ExtensionId, () => void>>;
  __controlClaims?: readonly (() => void)[];
  __canvasPaint?: Promise<number>;
};

/**
 * Opens today's canvas and inserts a single known rectangle above the seeded content.
 *
 * @param page - Demo tab to navigate and prepare.
 * @param query - Optional demo settings following the route's slash.
 * @returns The viewport, test shape and its stable element ID.
 */
async function openCanvas(page: Page, query = "") {
  await page.goto(`/${query}`);
  const today = page.locator('[data-journal-document="today"]');
  await today.getByRole("button", { name: "Edgeless", exact: true }).click();
  const canvas = today.locator(".edgeless-viewport");
  await canvas.evaluate((root) => root.scrollIntoView({ block: "start" }));
  const id = await page.evaluate(
    () =>
      (window as DemoWindow).__rivtoDemo.reactEditor.elements.insertElement({
        type: "rectangle",
        frame: { x: 440, y: 180, width: 120, height: 80 },
        props: { fill: "#ddddff" },
        zIndex: 10000,
      }).id,
  );
  const shape = canvas.locator(`[data-edgeless-object-id="${id}"]`);
  await expect(shape).toBeVisible();
  return { canvas, shape, id };
}

/**
 * Installs one real Edgeless extension from the opt-in demo or calls its current disposer.
 *
 * @param page - Journal demo with extension lifecycle controls enabled.
 * @param id - Stable selection or movement extension ID.
 * @param install - Whether to install instead of disposing the current registration.
 * @returns The requirements still missing for movement, or undefined when it is unregistered.
 * @throws If the fixture is missing the requested factory result or disposer.
 */
async function setExtension(page: Page, id: ExtensionId, install: boolean) {
  return page.evaluate(
    ({ id, install }) => {
      const host = window as DemoWindow;
      const { reactEditor, lifecycleExtensions } = host.__rivtoDemo;
      const disposers = (host.__extensionDisposers ??= {});
      if (install) {
        const extension = lifecycleExtensions?.find((item) => item.id === id);
        if (!extension) {
          throw new Error(`Missing demo extension: ${id}`);
        }
        disposers[id] = reactEditor.extensions.install(extension);
      } else {
        const dispose = disposers[id];
        if (!dispose) {
          throw new Error(`Missing demo extension disposer: ${id}`);
        }
        dispose();
      }
      return reactEditor.extensions.getMissingRequirements("movement.edgeless");
    },
    { id, install },
  );
}

/**
 * Reads the current rendered horizontal position of a canvas object.
 *
 * @param shape - One visible canvas object.
 * @returns The object's horizontal canvas coordinate including any inline transform.
 */
function renderedX(shape: Locator) {
  return shape.evaluate((element: HTMLElement) => {
    const { left, transform } = element.style;
    return Number.parseFloat(left) + new DOMMatrix(transform || undefined).e;
  });
}

/**
 * Mounts a host control whose pointer target is a child of the contributed class.
 *
 * @param shape - Visible canvas object to host the new control.
 * @returns Locator for the nested pointer target.
 */
async function appendHostControl(shape: Locator) {
  await shape.evaluate((host, token) => {
    const control = document.createElement("div");
    control.className = token;
    control.style.cssText = "position:absolute;inset:20px;pointer-events:auto";
    const target = document.createElement("span");
    target.textContent = "Host control";
    control.append(target);
    host.append(control);
  }, hostControlClass);
  return shape.getByText("Host control", { exact: true });
}

/**
 * Drags with native mouse input from the nested third-party control.
 *
 * @param page - Tab containing the mounted canvas.
 * @param control - Visible descendant receiving the gesture.
 * @returns Resolves after the button is released at the drag destination.
 */
async function dragControl(page: Page, control: Locator) {
  const box = await control.boundingBox();
  if (!box) {
    throw new Error("Expected a visible third-party control");
  }
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 54, y, { steps: 4 });
  await page.mouse.up();
}

test("keyboard movement waits for selection and reconnects once", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const { canvas, shape } = await openCanvas(page, "?extensionLifecycle=1");
  const x = await renderedX(shape);
  expect(await setExtension(page, "movement.edgeless", true)).toEqual(["selection.edgeless"]);
  await shape.click();
  await canvas.focus();
  await page.keyboard.press("Shift+ArrowRight");
  await expect(shape).not.toHaveAttribute("data-selected", "true");
  expect(await renderedX(shape)).toBe(x);

  expect(await setExtension(page, "selection.edgeless", true)).toEqual([]);
  await shape.click();
  await expect(shape).toHaveAttribute("data-selected", "true");
  await canvas.focus();
  await page.keyboard.press("Shift+ArrowRight");
  await expect.poll(() => renderedX(shape)).toBe(x + 10);

  expect(await setExtension(page, "selection.edgeless", false)).toEqual(["selection.edgeless"]);
  await expect(shape).not.toHaveAttribute("data-selected", "true");
  await page.keyboard.press("Shift+ArrowRight");
  expect(await renderedX(shape)).toBe(x + 10);

  expect(await setExtension(page, "selection.edgeless", true)).toEqual([]);
  await shape.click();
  await expect(shape).toHaveAttribute("data-selected", "true");
  await canvas.focus();
  await page.keyboard.press("Shift+ArrowRight");
  await expect.poll(() => renderedX(shape)).toBe(x + 20);

  expect(await setExtension(page, "movement.edgeless", false)).toBeUndefined();
  await page.keyboard.press("Shift+ArrowRight");
  await expect(shape).toHaveAttribute("data-selected", "true");
  expect(await renderedX(shape)).toBe(x + 20);
  expect(await setExtension(page, "movement.edgeless", true)).toEqual([]);
  await page.keyboard.press("Shift+ArrowRight");
  await expect.poll(() => renderedX(shape)).toBe(x + 30);
  expect(errors).toEqual([]);
});

test("keyboard movement uses the receiving panel selection", async ({ page }) => {
  await page.goto("/?elementRegistration=1&hideToolbar=1");
  const first = page.locator('[data-canvas="first"]');
  const second = page.locator('[data-canvas="second"]');
  await first.getByRole("button", { name: "Create badge" }).click();
  const firstBadge = first.locator('[data-edgeless-visual-kind="badge"]');
  const secondBadge = second.locator('[data-edgeless-visual-kind="badge"]');
  await firstBadge.click();
  await expect(firstBadge).toHaveAttribute("data-selected", "true");
  const firstX = await renderedX(firstBadge);

  await second.locator(".edgeless-viewport").focus();
  await page.keyboard.press("Shift+ArrowRight");
  expect(await renderedX(firstBadge)).toBe(firstX);

  await second.getByRole("button", { name: "Create badge" }).click();
  const secondX = await renderedX(secondBadge);

  await firstBadge.click();
  await first.locator(".edgeless-viewport").focus();
  await page.keyboard.press("Shift+ArrowRight");
  await expect.poll(() => renderedX(firstBadge)).toBe(firstX + 10);
  expect(await renderedX(secondBadge)).toBe(secondX);

  await secondBadge.click();
  await expect(secondBadge).toHaveAttribute("data-selected", "true");
  await second.locator(".edgeless-viewport").focus();
  await page.keyboard.press("Shift+ArrowRight");
  await expect.poll(() => renderedX(secondBadge)).toBe(secondX + 10);
  expect(await renderedX(firstBadge)).toBe(firstX + 10);
});

test("a canvas control descendant stays protected until the last claim is released", async ({
  page,
}) => {
  const { shape, id } = await openCanvas(page);
  const control = await appendHostControl(shape);
  const initialX = await renderedX(shape);
  await page.evaluate((token) => {
    const host = window as DemoWindow;
    const { extensions } = host.__rivtoDemo.reactEditor;
    host.__controlClaims = [
      extensions.install({
        id: "browser.host-control",
        setup: (editor) => {
          editor.extensions.shared.contribute("edgeless.controlClass", token);
        },
      }),
      extensions.shared.contribute("edgeless.controlClass", token),
    ];
  }, hostControlClass);

  for (const index of [0, 1]) {
    await dragControl(page, control);
    await expect(shape).not.toHaveAttribute("data-selected", "true");
    expect(await renderedX(shape)).toBe(initialX);
    await page.evaluate((index) => (window as DemoWindow).__controlClaims![index](), index);
  }

  await dragControl(page, control);
  await expect(shape).toHaveAttribute("data-selected", "true");
  await expect
    .poll(() =>
      page.evaluate(
        (id) => (window as DemoWindow).__rivtoDemo.reactEditor.elements.getElementNode(id)?.frame.x,
        id,
      ),
    )
    .toBeGreaterThan(initialX);
});

/**
 * Records the time spent in the real movement command and the panel's selection writes.
 *
 * @param page - Demo tab with the canvas mounted.
 * @returns Resolves after the browser-side timings are installed for this test.
 */
async function instrumentCanvas(page: Page) {
  await page.evaluate(() => {
    const { commands, panels } = (window as DemoWindow).__rivtoDemo.reactEditor;
    const selection = panels.getDefault()!.selection;
    const execute = commands.execute.bind(commands);
    const set = selection.set.bind(selection);
    commands.execute = (name, payload) => {
      if (name !== "edgeless.selection.move") {
        return execute(name, payload);
      }
      const start = performance.now();
      try {
        return execute(name, payload);
      } finally {
        performance.measure("canvas-command", { start });
      }
    };
    selection.set = (value) => {
      const start = performance.now();
      try {
        return set(value);
      } finally {
        performance.measure("canvas-command", { start });
      }
    };
  });
}

/**
 * Captures synchronous work and elapsed time to two animation frames for one native input.
 *
 * @param page - Browser tab with command timings installed.
 * @param input - Native event that begins this sample.
 * @param interact - Playwright action and assertion for the expected rendered result.
 * @returns Synchronous command timings in milliseconds and the input-to-frame proxy in milliseconds.
 */
async function measureCanvasInput(
  page: Page,
  input: "pointerdown" | "keydown",
  interact: () => Promise<void>,
) {
  await page.evaluate((type) => {
    performance.clearMeasures("canvas-command");
    window.addEventListener(
      type,
      () => {
        const start = performance.now();
        (window as DemoWindow).__canvasPaint = new Promise((resolve) =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() => resolve(performance.now() - start)),
          ),
        );
      },
      { capture: true, once: true },
    );
  }, input);
  await interact();
  return page.evaluate(async () => ({
    rendered: await (window as DemoWindow).__canvasPaint,
    sync: performance.getEntriesByName("canvas-command").map(({ duration }) => duration),
  }));
}

for (const repeat of [0, 200]) {
  test(`@performance selection and keyboard movement, repeat=${repeat}`, async ({ page }) => {
    test.setTimeout(120_000);
    const { canvas, shape, id } = await openCanvas(page, repeat ? `?repeat=${repeat}` : "");
    const x = await renderedX(shape);
    await instrumentCanvas(page);
    const samples = [];
    for (let sample = 0; sample < 5; sample += 1) {
      const selection = await measureCanvasInput(page, "pointerdown", async () => {
        await shape.click();
        await expect(shape).toHaveAttribute("data-selected", "true");
      });
      await canvas.focus();
      const movement = await measureCanvasInput(page, "keydown", async () => {
        await page.keyboard.press("Shift+ArrowRight");
        await expect.poll(() => renderedX(shape)).toBe(x + 10);
        await expect(shape).toHaveAttribute("data-selected", "true");
      });
      expect(selection.rendered).toBeGreaterThan(0);
      expect(selection.sync.length).toBeGreaterThan(0);
      expect(movement.rendered).toBeGreaterThan(0);
      expect(movement.sync).toHaveLength(1);
      expect(
        await page.evaluate(
          (id) =>
            (window as DemoWindow).__rivtoDemo.reactEditor.elements.getElementNode(id)?.frame.x,
          id,
        ),
      ).toBe(x + 10);
      await page.keyboard.press("Shift+ArrowLeft");
      await expect.poll(() => renderedX(shape)).toBe(x);
      await page.keyboard.press("Escape");
      await expect(shape).not.toHaveAttribute("data-selected", "true");
      if (sample > 0) {
        samples.push({ selection, movement });
      }
    }
    console.log(`canvas interaction repeat=${repeat}: ${JSON.stringify(samples)}`);
  });

  test(`@performance claimed control pointer input, repeat=${repeat}`, async ({ page }) => {
    test.setTimeout(120_000);
    const { shape, id } = await openCanvas(page, repeat ? `?repeat=${repeat}` : "");
    const control = await appendHostControl(shape);
    const x = await renderedX(shape);
    await page.evaluate((token) => {
      (window as DemoWindow).__rivtoDemo.reactEditor.extensions.shared.contribute(
        "edgeless.controlClass",
        token,
      );
    }, hostControlClass);
    await instrumentCanvas(page);
    const samples = [];
    for (let sample = 0; sample < 5; sample += 1) {
      const timing = await measureCanvasInput(page, "pointerdown", async () => {
        await dragControl(page, control);
        await expect(shape).not.toHaveAttribute("data-selected", "true");
        expect(await renderedX(shape)).toBe(x);
      });
      expect(timing.rendered).toBeGreaterThan(0);
      expect(timing.sync).toHaveLength(0);
      expect(
        await page.evaluate(
          (id) =>
            (window as DemoWindow).__rivtoDemo.reactEditor.elements.getElementNode(id)?.frame.x,
          id,
        ),
      ).toBe(x);
      if (sample > 0) {
        samples.push(timing);
      }
    }
    console.log(`claimed control repeat=${repeat}: ${JSON.stringify(samples)}`);
  });
}
