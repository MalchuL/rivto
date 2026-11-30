import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import type { ReactEditorApi } from "@chulane/rivto-react";

type DemoWindow = Window & { __rivtoDemo: { editor: ReactEditorApi } };
const TODAY = '[data-journal-document="today"]';
const COMMAND = "demo.elements.screenshot";

/**
 * Mounts the default Edgeless demo and adds three independently colored objects.
 *
 * @param page - Browser page for the demo.
 * @returns The journal locator after the test elements are visible.
 */
async function openCanvas(page: Page) {
  await page.goto("/");
  const today = page.locator(TODAY);
  await today.getByRole("button", { name: "Edgeless", exact: true }).click();
  await page.evaluate(() => {
    const { elements } = (window as unknown as DemoWindow).__rivtoDemo.editor;
    for (const [id, x, width, height, fill, rotation] of [
      ["capture-red", 100, 60, 40, "#ea2121", 90],
      ["capture-green", 220, 60, 40, "#21a53c", 0],
      ["capture-blue", 174, 36, 30, "#133ee1", 0],
    ] as const) {
      elements.insertElement({
        id,
        type: "rectangle",
        frame: { x, y: 110, width, height },
        zIndex: 1000,
        props: { fill, rotation, strokeWidth: 0 },
      });
    }
  });
  await today.locator('[data-canvas-element="capture-red"]').waitFor();
  return today;
}

test("captures a group at canvas scale with selected objects in their original positions", async ({
  page,
}) => {
  const today = await openCanvas(page);
  await today.getByRole("button", { name: "Zoom in", exact: true }).click();
  await expect(today.locator(".edgeless-viewport")).toHaveAttribute("data-edgeless-zoom", "1.1");
  const image = await page.evaluate(async (command) => {
    const { editor } = (window as unknown as DemoWindow).__rivtoDemo;
    editor.elements.insertElement({
      id: "capture-group",
      type: "group",
      childIds: ["capture-red", "capture-green"],
      frame: { x: 100, y: 100, width: 180, height: 60 },
      zIndex: 1000,
    });
    const blob = (await editor.commands.execute(command, ["capture-group", "capture-red"])) as Blob;
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    return {
      type: blob.type,
      width: canvas.width,
      height: canvas.height,
      red: [...context.getImageData(28, 38, 1, 1).data],
      gap: [...context.getImageData(88, 38, 1, 1).data],
      green: [...context.getImageData(148, 38, 1, 1).data],
      deselected: !editor.selection.get(),
    };
  }, COMMAND);
  expect(image).toEqual({
    type: "image/png",
    width: 186,
    height: 76,
    red: [234, 33, 33, 255],
    gap: [255, 255, 255, 255],
    green: [33, 165, 60, 255],
    deselected: true,
  });
  await expect(
    page.evaluate((command) => {
      const { editor } = (window as unknown as DemoWindow).__rivtoDemo;
      return editor.commands.execute(command, ["missing-element"]);
    }, COMMAND),
  ).rejects.toThrow(/missing-element.*not rendered/);
});

for (const viaPicker of [false, true]) {
  test(`saves a single element selected by pointer via ${viaPicker ? "picker" : "download"}`, async ({
    page,
  }) => {
    await page.addInitScript((pick) => {
      Object.defineProperty(window, "showSaveFilePicker", {
        value: pick
          ? async ({ suggestedName }: { suggestedName: string }) => {
              const directory = await navigator.storage.getDirectory();
              return directory.getFileHandle(suggestedName, { create: true });
            }
          : undefined,
      });
    }, viaPicker);
    const today = await openCanvas(page);
    const save = today.getByRole("button", { name: "Save element screenshot…" });
    await expect(save).toBeDisabled();
    const element = today.locator('[data-canvas-element="capture-green"]');
    await element.click();
    await expect(element).toHaveAttribute("data-selected", "true");
    await expect(save).toBeEnabled();
    const blobType = await page.evaluate(async (command) => {
      const { editor } = (window as unknown as DemoWindow).__rivtoDemo;
      return ((await editor.commands.execute(command)) as Blob).type;
    }, COMMAND);
    expect(blobType).toBe("image/png");
    await expect(save).toBeDisabled();
    await expect(element).not.toHaveAttribute("data-selected");
    await element.click();

    const filename = "rivto-elements.png";
    if (viaPicker) {
      await save.click();
      await expect
        .poll(() =>
          page.evaluate(async (name) => {
            const directory = await navigator.storage.getDirectory();
            const handle = await directory.getFileHandle(name, { create: true });
            const file = await handle.getFile();
            if (file.size < 24) {
              return null;
            }
            const bytes = await file.slice(0, 24).arrayBuffer();
            const view = new DataView(bytes);
            return [view.getUint32(0), view.getUint32(16), view.getUint32(20)];
          }, filename),
        )
        .toEqual([0x89504e47, 76, 56]);
    } else {
      const [download] = await Promise.all([page.waitForEvent("download"), save.click()]);
      expect(download.suggestedFilename()).toBe(filename);
      const png = await readFile(await download.path());
      expect(png.subarray(1, 4).toString()).toBe("PNG");
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([76, 56]);
    }
    await expect(element).not.toHaveAttribute("data-selected");
  });
}
