import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import type { ReactEditorApi } from "@chulane/rivto-react";

type DemoWindow = Window & { __rivtoDemo: { editor: ReactEditorApi } };
const TODAY = '[data-journal-document="today"]';
const COMMAND = "demo.blocks.screenshot";

for (const mode of ["Page", "Edgeless"] as const) {
  test(`${mode} command captures only requested subtrees with the CSS block gap`, async ({
    page,
  }) => {
    await page.goto("/?test_features=1");
    await page.locator(`${TODAY} [data-block-content]`).first().waitFor();
    const ids = await page.evaluate(() => {
      const { blocks } = (window as unknown as DemoWindow).__rivtoDemo.editor;
      const parent = blocks.insertBlock({
        type: "paragraph",
        content: "Screenshot parent",
        listProps: { style: { background: { color: "#ea2121" } } },
        children: [{ type: "paragraph", content: "Screenshot child" }],
      });
      const sibling = blocks.insertBlock({
        type: "paragraph",
        content: "Screenshot sibling",
        listProps: { style: { background: { color: "#21a53c" } } },
      });
      return { parent: parent.id, child: parent.children[0]!.id, sibling: sibling.id };
    });
    if (mode === "Edgeless") {
      await page.getByRole("button", { name: mode, exact: true }).first().click();
    } else {
      await page.addStyleTag({
        content: `${TODAY} .page-surface { --rivto-block-gap: clamp(13px, 1rem, 17px); }`,
      });
    }
    await page.locator(`${TODAY} [data-block-id="${ids.child}"]`).waitFor();

    const image = await page.evaluate(
      async ({ parent, child, sibling, command, padding, gap }) => {
        const { editor } = (window as unknown as DemoWindow).__rivtoDemo;
        const panel = editor.panels.getActive() ?? editor.panels.getDefault()!;
        const root = panel.getRoot()!;
        const first = root.querySelector<HTMLElement>(`[data-block-id="${sibling}"]`)!;
        const second = root.querySelector<HTMLElement>(`[data-block-id="${parent}"]`)!;
        const width = Math.max(first.offsetWidth, second.offsetWidth);
        const height = first.offsetHeight + second.offsetHeight;
        const blob = (await editor.commands.execute(command, [
          sibling,
          child,
          parent,
          sibling,
        ])) as Blob;
        const bitmap = await createImageBitmap(blob);
        const canvas = document.createElement("canvas");
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const context = canvas.getContext("2d")!;
        context.drawImage(bitmap, 0, 0);
        bitmap.close();

        return {
          type: blob.type,
          dimensionsMatch:
            canvas.width === width + 2 * padding && canvas.height === height + 2 * padding + gap,
          first: [
            ...context.getImageData(padding + first.offsetWidth - 12, padding + 12, 1, 1).data,
          ],
          second: [
            ...context.getImageData(
              padding + second.offsetWidth - 12,
              padding + first.offsetHeight + gap + 12,
              1,
              1,
            ).data,
          ],
          gap: [
            ...context.getImageData(
              padding + Math.min(first.offsetWidth, second.offsetWidth) - 12,
              padding + first.offsetHeight + Math.floor(gap / 2),
              1,
              1,
            ).data,
          ],
          deselected: !panel.selection.get(),
        };
      },
      { ...ids, command: COMMAND, padding: 8, gap: mode === "Page" ? 16 : 4 },
    );
    expect(image).toMatchObject({
      type: "image/png",
      dimensionsMatch: true,
      deselected: true,
      first: [33, 165, 60, 255],
      second: [234, 33, 33, 255],
      gap: [255, 255, 255, 255],
    });
    await page.addStyleTag({
      content: '[data-block-selected="true"] { background: #123456 !important }',
    });
    const selected = await page.evaluate(
      async ({ sibling, command, padding }) => {
        const { editor } = (window as unknown as DemoWindow).__rivtoDemo;
        const panel = editor.panels.getActive() ?? editor.panels.getDefault()!;
        panel.selection.set({
          type: "selection",
          blocks: [{ id: sibling, start: 0, end: -1 }],
          anchorBlockId: sibling,
          focusBlockId: sibling,
        });
        const node = panel.getRoot()!.querySelector<HTMLElement>(`[data-block-id="${sibling}"]`)!;
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        const selectedBackground = getComputedStyle(node).backgroundColor;
        const bitmap = await createImageBitmap((await editor.commands.execute(command)) as Blob);
        const canvas = document.createElement("canvas");
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const context = canvas.getContext("2d")!;
        context.drawImage(bitmap, 0, 0);
        const result = {
          dimensionsMatch:
            bitmap.width === node.offsetWidth + 2 * padding &&
            bitmap.height === node.offsetHeight + 2 * padding,
          selectedBackground,
          capturedPixel: [
            ...context.getImageData(bitmap.width - padding - 12, padding + 12, 1, 1).data,
          ],
          edges: [
            [padding - 1, padding + 12],
            [bitmap.width - padding, padding + 12],
            [Math.floor(bitmap.width / 2), padding - 1],
            [Math.floor(bitmap.width / 2), bitmap.height - padding],
          ].map(([x, y]) => [...context.getImageData(x!, y!, 1, 1).data]),
          deselected: !panel.selection.get() && !node.hasAttribute("data-block-selected"),
        };
        bitmap.close();
        return result;
      },
      { ...ids, command: COMMAND, padding: 8 },
    );
    expect(selected).toEqual({
      dimensionsMatch: true,
      selectedBackground: "rgb(18, 52, 86)",
      capturedPixel: [33, 165, 60, 255],
      edges: Array.from({ length: 4 }, () => [255, 255, 255, 255]),
      deselected: true,
    });
    await expect(
      page.evaluate((command) => {
        const { editor } = (window as unknown as DemoWindow).__rivtoDemo;
        return editor.commands.execute(command, ["missing-block"]);
      }, COMMAND),
    ).rejects.toThrow(/missing-block.*not rendered/);
  });
}

for (const saveViaPicker of [false, true]) {
  test(`block menu saves selected blocks via ${saveViaPicker ? "file picker" : "download"}`, async ({
    page,
  }) => {
    await page.addInitScript((pick) => {
      Object.defineProperty(window, "showSaveFilePicker", {
        configurable: true,
        value: pick
          ? async ({ suggestedName }: { suggestedName: string }) => {
              const directory = await navigator.storage.getDirectory();
              return directory.getFileHandle(suggestedName, { create: true });
            }
          : undefined,
      });
    }, saveViaPicker);
    await page.goto("/");
    const rows = page.locator(`${TODAY} [data-block-id] > .rivto-block-row`);
    const first = rows.first();
    await rows.nth(1).waitFor();
    const ids = await rows.evaluateAll((elements) =>
      elements.slice(0, 2).map((row) => row.parentElement!.dataset.blockId!),
    );
    await first.hover();
    await page.evaluate((blockIds) => {
      const { editor } = (window as unknown as DemoWindow).__rivtoDemo;
      editor.selection.set({
        type: "selection",
        blocks: blockIds.map((id) => ({ id, start: 0, end: -1 })),
        anchorBlockId: blockIds[0],
        focusBlockId: blockIds[1],
      });
    }, ids);
    await first.locator(".block-handle").click({ button: "right" });
    const save = page.getByRole("menuitem", { name: "Save block screenshot…" });
    const download = saveViaPicker ? null : page.waitForEvent("download");
    await save.click();
    const filename = "rivto-blocks.png";
    if (download) {
      const file = await download;
      expect(file.suggestedFilename()).toBe(filename);
      const png = await readFile(await file.path());
      expect(png.subarray(1, 4).toString()).toBe("PNG");
    } else {
      await expect
        .poll(() =>
          page.evaluate(async (name) => {
            const directory = await navigator.storage.getDirectory();
            const handle = await directory.getFileHandle(name, { create: true });
            const file = await handle.getFile();
            return file.slice(1, 4).text();
          }, filename),
        )
        .toBe("PNG");
    }
    for (const id of ids) {
      const block = page.locator(`${TODAY} [data-block-id="${id}"]`);
      await expect(block).not.toHaveAttribute("data-block-selected");
    }
  });
}
