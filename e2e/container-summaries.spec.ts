import { ROOT_BLOCK_SELECTOR } from "./dom-markers";
/** Browser regression for contentless container headers and collapsed summaries. */
import { expect, test } from "@playwright/test";
import type { ReactEditor } from "@chulane/rivto-react";
import type { DocumentEditorAPI } from "@chulane/rivto";

const ROW_CLASS = "rivto-block-row";
const CONTENT_FLOW_CLASS = "rivto-block-content";
const PAGE_SURFACE_CLASS = "page-surface";
const DRAG_HANDLE_CLASS = "block-handle";

test("slash converts the current root to each structural container", async ({ page }) => {
  for (const [query, command, type] of [
    ["bento", "block.bento.insert", "bento"],
    ["table", "block.table.insert", "table"],
    ["kanban", "block.kanban.insert", "kanban"],
    ["columns", "block.columns.insert", "columns"],
  ] as const) {
    await page.goto("/?test_features=1");
    const content = page
      .locator(`.${PAGE_SURFACE_CLASS} ${ROOT_BLOCK_SELECTOR} > .${ROW_CLASS} [data-block-content]`)
      .first();
    const blockId = await content
      .locator("xpath=ancestor::*[@data-block-id][1]")
      .getAttribute("data-block-id");
    if (!blockId) {
      throw new Error("Expected an editable root block");
    }
    const before = await page.evaluate(() => {
      const editor = (
        window as unknown as {
          __rivtoDemo: { editor: DocumentEditorAPI };
        }
      ).__rivtoDemo.editor;
      return editor.blocks.getBlocks().map((block) => block.id);
    });
    const block = page.locator(`[data-block-id="${blockId}"]`);
    await content.click();
    await page.keyboard.press("End");
    await page.keyboard.type(`/${query}`);
    await page.locator(`[data-slash-command="${command}"]`).click();
    await expect(block).toHaveAttribute("data-block-type", type);
    await expect
      .poll(() =>
        page.evaluate(() => {
          const editor = (
            window as unknown as {
              __rivtoDemo: { editor: DocumentEditorAPI };
            }
          ).__rivtoDemo.editor;
          return editor.blocks.getBlocks().map((candidate) => candidate.id);
        }),
      )
      .toEqual(before);
    await page.evaluate(() => {
      const editor = (
        window as unknown as {
          __rivtoDemo: { editor: DocumentEditorAPI };
        }
      ).__rivtoDemo.editor;
      editor.history.undo();
    });
    await expect(block).toHaveAttribute("data-block-type", "paragraph");
    await expect(block.locator("[data-block-content]")).toContainText(`/${query}`);
  }
});

test("renders aligned contentless container summaries from reactive block snapshots", async ({
  page,
}) => {
  await page.goto("/?test_features=1");

  const containers = [
    { type: "bento", name: "Bento", stats: "3 tiles" },
    { type: "table", name: "Table", stats: "3 × 3" },
    { type: "kanban", name: "Kanban", stats: "3 columns · 1 card" },
    { type: "columns", name: "Columns", stats: "2 columns" },
  ] as const;
  const referenceToggle = page
    .locator(
      `[data-journal-document="today"] > .page-surface ${ROOT_BLOCK_SELECTOR}[data-block-type="paragraph"] > .${ROW_CLASS} [data-collapse-toggle]`,
    )
    .first();
  const referenceToggleBox = (await referenceToggle.boundingBox())!;

  for (const { type, name, stats } of containers) {
    const block = page.locator(`[data-block-type="${type}"]`).first();
    const row = block.locator(`:scope > .${ROW_CLASS}`);
    const summary = row.locator(`:scope > .${CONTENT_FLOW_CLASS} > [data-block-selection-anchor]`);
    const toggle = row.locator("[data-collapse-toggle]");
    await block.scrollIntoViewIfNeeded();
    await expect(summary).not.toHaveAttribute("contenteditable");
    if (type === "bento" || type === "kanban") {
      await expect(row.getByText(name, { exact: true })).toHaveCount(0);
    }
    await expect(summary).toHaveCSS("height", "0px");
    await expect(row).toHaveCSS("height", "24px");

    const geometry = await block.evaluate((element) => {
      const row = element.querySelector(":scope > .rivto-block-row")!.getBoundingClientRect();
      const children = element
        .querySelector(":scope > .rivto-block-children")!
        .getBoundingClientRect();
      return { rowBottom: row.bottom, childrenTop: children.top };
    });
    expect(geometry.childrenTop, `${type} contentless row overlaps child layout`).toBeLessThan(
      geometry.rowBottom,
    );

    const toggleBox = (await toggle.boundingBox())!;
    expect(toggleBox.x, `${type} collapse offset`).toBeCloseTo(referenceToggleBox.x, 0);

    await toggle.click();
    await expect(row.getByRole("textbox", { name: `${name} name` })).toBeVisible();
    await expect(row.getByText(stats, { exact: true })).toBeVisible();
  }

  await expect
    .poll(() =>
      page.evaluate(() => {
        const editor = (
          window as unknown as {
            __rivtoDemo: { editor: DocumentEditorAPI };
          }
        ).__rivtoDemo.editor;
        return ["bento", "table", "kanban", "columns"].map(
          (type) => editor.blocks.getBlocks().find((block) => block.type === type)?.content,
        );
      }),
    )
    .toEqual(["", "", "", ""]);

  await page.evaluate(() => {
    const editor = (
      window as unknown as {
        __rivtoDemo: { editor: DocumentEditorAPI };
      }
    ).__rivtoDemo.editor;
    const bento = editor.blocks.getBlocks().find((block) => block.type === "bento")!;
    const tile = editor.blocks.insertBlock({ type: "paragraph", content: "Fourth tile" }).id;
    editor.blocks.moveBlocks([tile], bento.id, "inside");
  });
  await expect(
    page.locator('[data-block-type="bento"]').first().getByText("4 tiles", { exact: true }),
  ).toBeVisible();

  await page.evaluate(() => {
    const editor = (
      window as unknown as {
        __rivtoDemo: { editor: DocumentEditorAPI };
      }
    ).__rivtoDemo.editor;
    for (const type of ["bento", "kanban", "table"]) {
      const block = editor.blocks.getBlocks().find((candidate) => candidate.type === type)!;
      editor.blocks.updateBlock(block.id, { listProps: { collapsed: false } });
      editor.blocks.removeBlocks(block.children.map((child) => child.id));
    }
  });
  for (const [type, minimumHeight] of [
    ["bento", 96],
    ["kanban", 192],
    ["table", 96],
  ] as const) {
    const block = page.locator(`[data-block-type="${type}"]`).first();
    await expect(block.locator(":scope > .rivto-block-children > [data-block-id]")).toHaveCount(0);
    expect((await block.boundingBox())!.height, `${type} empty height`).toBeGreaterThanOrEqual(
      minimumHeight,
    );
  }
});

test("selects TODO storage from its toolbar without blocking search", async ({ page }) => {
  await page.goto("/?test_features=1");
  const storage = page.locator('[data-block-type="todo-storage"]').first();
  const toolbar = storage.locator(".rivto-todo-storage-toolbar");
  await toolbar.click({ position: { x: 1, y: 1 }, modifiers: ["Control"] });
  await expect(storage).toHaveAttribute("data-block-selected", "true");
  const search = storage.getByRole("searchbox", { name: "Search TODOs" });
  await search.fill("task");
  await expect(search).toHaveValue("task");
});

test("renders a compact TODO storage summary while collapsed", async ({ page }) => {
  await page.goto("/?test_features=1");
  const storage = page.locator('[data-block-type="todo-storage"]');
  await storage.locator(`:scope > .${ROW_CLASS} [data-collapse-toggle]`).click();
  await expect(storage.getByRole("textbox", { name: "TODO storage name" })).toBeVisible();
  await expect(storage.getByText("3 items", { exact: true })).toBeVisible();
  await expect(storage.locator(":scope > .rivto-block-children")).toBeHidden();
  await expect(storage.locator(":scope > .rivto-block-children > [data-block-id]")).toHaveCount(0);
  expect((await storage.boundingBox())!.height).toBeLessThan(88);
});

test("gives collapsed container summaries the same appearance", async ({ page }) => {
  await page.goto("/?test_features=1");
  const styles = [];
  for (const type of ["bento", "kanban", "todo-storage", "columns", "table"]) {
    const block = page.locator(`[data-block-type="${type}"]`).first();
    const toggle = block.locator(`:scope > .${ROW_CLASS} [data-collapse-toggle]`);
    // Keep the toggle away from the viewport edge while widgets above it finish loading.
    await toggle.evaluate((button) => button.scrollIntoView({ block: "center" }));
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    const summary = block.locator(
      `:scope > .${ROW_CLASS} > .${CONTENT_FLOW_CLASS} > [data-block-selection-anchor]`,
    );
    await expect(summary).not.toBeEmpty();
    // TODO storage paints the header once so translucent fills do not stack.
    // The summary still owns its padding, rounding and inset border.
    const header = block.locator(":scope > .rivto-todo-storage-header");
    const background = type === "todo-storage" ? header : summary;
    if (type === "todo-storage") {
      await expect(summary).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    }
    styles.push({
      backgroundColor: await background.evaluate(
        (element) => getComputedStyle(element).backgroundColor,
      ),
      ...(await summary.evaluate((element) => {
        const { borderRadius, padding, boxShadow } = getComputedStyle(element);
        return { borderRadius, padding, boxShadow };
      })),
    });
  }
  expect(styles[1]).toEqual(styles[0]);
  expect(styles[2]).toEqual(styles[0]);
  expect(styles[3]).toEqual(styles[0]);
  expect(styles[4]).toEqual(styles[0]);
});

test("persists editable collapsed container names", async ({ page }) => {
  await page.goto("/?test_features=1");
  for (const [type, name] of [
    ["bento", "Bento"],
    ["kanban", "Kanban"],
    ["todo-storage", "TODO storage"],
  ]) {
    const block = page.locator(`[data-block-type="${type}"]`).first();
    const toggle = block.locator(`:scope > .${ROW_CLASS} [data-collapse-toggle]`);
    await toggle.click();
    const title = block.getByRole("textbox", { name: `${name} name` });
    await title.fill(`My ${name}`);
    await toggle.click();
    await toggle.click();
    await expect(block.getByRole("textbox", { name: `${name} name` })).toHaveText(`My ${name}`);
  }
});

test("reveals root block handles in their headers and exposed lateral gutters", async ({
  page,
}) => {
  await page.goto("/?test_features=1");
  const surfaceBox = (await page.locator(`.${PAGE_SURFACE_CLASS}`).first().boundingBox())!;

  for (const type of ["bento", "table", "columns", "kanban", "todo-storage"] as const) {
    const block = page.locator(`[data-block-type="${type}"]`).first();
    await block.scrollIntoViewIfNeeded();
    const body = block.locator(":scope > .rivto-block-children");
    const handle = block.locator(`:scope > .${ROW_CLASS} .${DRAG_HANDLE_CLASS}`);
    await expect(handle, `${type} optional drag extension handle`).toHaveCount(1);
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    const handleBox = (await handle.boundingBox())!;

    await page.mouse.move(0, 0);
    await expect(handle, `${type} hidden root handle`).toHaveCSS("opacity", "0");
    await expect(handle, `${type} idle root handle`).toHaveCSS("pointer-events", "auto");
    await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
    await expect(handle, `${type} directly hovered root handle`).toHaveCSS("opacity", "1");
    await page.mouse.move(0, 0);
    const bodyBox = (await body.boundingBox())!;
    for (const x of [surfaceBox.x + 8, surfaceBox.x + surfaceBox.width - 8]) {
      await page.mouse.move(0, 0);
      await page.mouse.move(x, bodyBox.y + bodyBox.height / 2);
      await expect(handle, `${type} root handle beside its body`).toHaveCSS("opacity", "1");
    }
    await page.mouse.move(0, 0);
    const bodyPoint = { x: surfaceBox.x + 8, y: bodyBox.y + bodyBox.height / 2 };
    const handlePoint = {
      x: handleBox.x + handleBox.width / 2,
      y: handleBox.y + handleBox.height / 2,
    };
    await page.mouse.move(bodyPoint.x, bodyPoint.y);
    await expect(handle, `${type} root handle`).toHaveCSS("opacity", "1");
    await expect(handle, `${type} root handle`).toHaveCSS("pointer-events", "auto");
    await page.mouse.move(handlePoint.x, handlePoint.y, {
      steps: 16,
    });
    const hitLabel = await page.evaluate(
      ({ x, y }) =>
        document.elementFromPoint(x, y)?.closest(".block-handle")?.getAttribute("aria-label"),
      {
        x: handleBox.x + handleBox.width / 2,
        y: handleBox.y + handleBox.height / 2,
      },
    );
    expect(hitLabel, `${type} handle hit target`).toBe(await handle.getAttribute("aria-label"));
    expect(
      await handle.evaluate((element) => element.matches(":hover")),
      `${type} hovered root handle`,
    ).toBe(true);
    await expect(handle, `${type} armed root handle`).toHaveAttribute(
      "aria-roledescription",
      "draggable",
    );

    if (type === "columns") {
      const child = block.locator(`[data-block-type="paragraph"]`).first();
      const childRow = child.locator(`:scope > .${ROW_CLASS}`);
      const childHandle = childRow.locator(`.${DRAG_HANDLE_CLASS}`);
      const childRowBox = (await childRow.boundingBox())!;
      await page.mouse.move(
        childRowBox.x + childRowBox.width / 2,
        childRowBox.y + childRowBox.height / 2,
      );
      await expect(childHandle, "columns visible child handle").toHaveCSS("opacity", "1");
      const childBox = (await childHandle.boundingBox())!;
      expect(childBox.x, "columns handles do not overlap").toBeGreaterThanOrEqual(
        handleBox.x + handleBox.width,
      );
      await page.mouse.move(childBox.x + childBox.width / 2, childBox.y + childBox.height / 2, {
        steps: 20,
      });
      const childHitLabel = await page.evaluate(
        ({ x, y }) =>
          document.elementFromPoint(x, y)?.closest(".block-handle")?.getAttribute("aria-label"),
        {
          x: childBox.x + childBox.width / 2,
          y: childBox.y + childBox.height / 2,
        },
      );
      expect(childHitLabel, "columns child handle hit target").toBe(
        await childHandle.getAttribute("aria-label"),
      );
      await expect(childHandle, "columns armed child handle").toHaveAttribute(
        "aria-roledescription",
        "draggable",
      );
    }
  }
});

for (const mode of ["block", "edgeless"] as const) {
  test(`uses layout hover for a custom block's handle in ${mode}`, async ({ page }) => {
    await page.goto("/?test_features=1");
    const id = await page.evaluate((mode) => {
      const { editor, reactEditor } = (
        window as unknown as {
          __rivtoDemo: {
            editor: DocumentEditorAPI;
            reactEditor: ReactEditor;
          };
        }
      ).__rivtoDemo;
      // The custom type shares ordinary rendering and receives hover without type-specific metadata.
      reactEditor.blockTypes.register({
        definition: {
          type: "test-container",
          title: "Custom container",
        },
        render: reactEditor.renderers.get("paragraph")!,
      });
      const block = editor.blocks.insertBlock({
        type: "test-container",
        content: "Custom container",
        children: [{ type: "columns-column", children: [{ type: "paragraph", content: "Child" }] }],
      });
      editor.load({ ...editor.dump(), rootElementIds: [], blocks: [block], elements: [] });
      if (mode === "edgeless") {
        editor.elements.insertElement({
          type: "block",
          zIndex: 0,
          frame: { x: 20, y: 20, width: 800, height: 400 },
          props: { startBlockId: block.id, endBlockId: block.id, borderless: false },
        });
      }
      return block.id;
    }, mode);
    const today = page.locator('[data-journal-document="today"]');
    if (mode === "edgeless") {
      await today.getByRole("button", { name: "Edgeless", exact: true }).click();
    }
    const block = today.locator(`[data-block-id="${id}"]`);
    const handle = block.locator(`:scope > .${ROW_CLASS} .${DRAG_HANDLE_CLASS}`);
    expect(await block.evaluate((element) => getComputedStyle(element, "::before").content)).toBe(
      "none",
    );
    await page.mouse.move(0, 0);
    await expect(handle).toHaveCSS("opacity", "0");
    await expect(handle).toHaveCSS("pointer-events", "auto");
    await block.locator(":scope > .rivto-block-row").hover();
    await expect(handle).toHaveCSS("opacity", "1");
    await handle.hover();
    await expect(handle).toHaveAttribute("aria-roledescription", "draggable");
    expect(
      await handle.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        return (
          element.ownerDocument.elementFromPoint(
            rect.x + rect.width / 2,
            rect.y + rect.height / 2,
          ) === element
        );
      }),
    ).toBe(true);

    // Changing type keeps generic row ownership and does not leave type-specific decoration.
    await page.evaluate((blockId) => {
      (
        window as unknown as {
          __rivtoDemo: { editor: DocumentEditorAPI };
        }
      ).__rivtoDemo.editor.blocks.setBlockType(blockId, "paragraph");
    }, id);
    await page.mouse.move(0, 0);
    await expect(handle).toHaveCSS("pointer-events", "auto");
  });
}

test("generic row hover works in both views without the drag extension", async ({ page }) => {
  await page.goto("/?editorLifecycle=1");
  await expect(page.locator('[data-lifecycle-state="ready"]')).toBeVisible();
  await page.evaluate(() => {
    const editor = (window as unknown as { __rivtoLifecycleEditor: ReactEditor })
      .__rivtoLifecycleEditor;
    editor.blockTypes.register({
      definition: { type: "hover-block" },
      render: editor.renderers.get("paragraph")!,
    });
    editor.blocks.insertBlock({
      id: "hover-block",
      type: "hover-block",
      content: "Hover header",
      children: [{ type: "paragraph", content: "Hover body" }],
    });
  });
  const blocks = page.locator('[data-block-id="hover-block"]');
  await expect(blocks).toHaveCount(2);
  for (const block of await blocks.all()) {
    const row = block.locator(":scope > .rivto-block-row");
    const handle = row.locator(".block-handle");
    await expect(handle).not.toHaveAttribute("data-draggable");
    await row.hover();
    await expect(handle).toHaveCSS("opacity", "1");
    await handle.click({ button: "right" });
    await expect(page.getByRole("menu").first()).toBeVisible();
    await page.keyboard.press("Escape");
  }
  // Escape restores menu focus to the handle; move focus away before testing idle visibility.
  await page.getByRole("button", { name: "Inspect", exact: true }).click();
  await page.mouse.move(0, 0);
  for (const block of await blocks.all()) {
    await expect(block.locator(":scope > .rivto-block-row .block-handle")).toHaveCSS(
      "opacity",
      "0",
    );
  }
});
