import { expect, test, type Locator, type Page } from "@playwright/test";
import type { ReactEditorApi } from "@chulane/rivto-react";
import type { DocumentEditorAPI } from "@chulane/rivto";

type Demo = { __rivtoDemo: { editor: DocumentEditorAPI; reactEditor: ReactEditorApi } };

/**
 * Loads the demo and seeds nested targets before measuring menu interactions.
 *
 * @param page - Browser page hosting the demo editor.
 * @param repeat - Demo fixture repetition count; zero uses the normal document.
 * @returns IDs for a nested parent/child pair and a separate sibling target.
 */
async function seed(page: Page, repeat = 0) {
  await page.goto(`/?test_features=1&repeat=${repeat}`);
  await page.locator('[data-journal-document="today"] [data-block-content]').first().waitFor();
  return page.evaluate(() => {
    const { editor } = (window as unknown as Demo).__rivtoDemo;
    const first = editor.blocks.getRootIds()[0]!;
    const parent = editor.blocks.insertBlock(
      {
        type: "paragraph",
        content: "Handle parent",
        children: [
          {
            type: "paragraph",
            content: "Handle child",
            children: [{ type: "paragraph", content: "Handle leaf" }],
          },
        ],
      },
      editor.blocks.getInsertionDestinationAfter(first),
    );
    const other = editor.blocks.insertBlock(
      { type: "paragraph", content: "Handle other" },
      editor.blocks.getInsertionDestinationAfter(parent.id),
    );
    return { parent: parent.id, child: parent.children[0]!.id, other: other.id };
  });
}

/**
 * Opens a row's own menu without accidentally selecting a nested handle.
 *
 * @param page - Browser page containing the seeded demo document.
 * @param id - Document-local block ID whose direct row owns the handle.
 * @returns Completion after right-clicking the handle and observing a visible menu.
 */
async function menu(page: Page, id: string) {
  const row = page
    .locator(`[data-journal-document="today"] [data-block-id="${id}"] > .rivto-block-row`)
    .first();
  await row.hover();
  await row
    .locator(":scope > :is(.rivto-slot, .rivto-block-slot) > .block-handle")
    .click({ button: "right" });
  await expect(page.getByRole("menu").first()).toBeVisible();
}

/**
 * Reads an icon's computed dimensions without including menu animation transforms.
 *
 * @param icon - Rendered icon in the context menu.
 * @returns Width and height as CSS values.
 */
async function iconSize(icon: Locator): Promise<string[]> {
  return icon.evaluate((element) => {
    const style = getComputedStyle(element);
    return [style.width, style.height];
  });
}
test("an open block menu reflects changes to its target", async ({ page }) => {
  const ids = await seed(page);
  await page.evaluate(() => {
    window.__rivtoDemo.reactEditor.blockContextMenu.register({
      id: "test.live-target",
      title: "Target is ready",
      isAvailable: ({ reactPanel, blockId }) =>
        reactPanel.blocks.getBlockNode(blockId)?.content === "Ready",
      execute: () => {},
    });
  });
  await page.locator(`[data-block-id="${ids.other}"] [data-block-content]`).first().click();
  await menu(page, ids.other);
  await expect(page.getByRole("menuitem", { name: "Target is ready" })).toHaveCount(0);
  await page.evaluate(
    (id) => window.__rivtoDemo.editor.blocks.updateBlock(id, { content: "Ready" }),
    ids.other,
  );
  await expect(page.getByRole("menuitem", { name: "Target is ready" })).toBeVisible();
});

test("an open block menu reflects changes to a nested block", async ({ page }) => {
  const ids = await seed(page);
  await page.evaluate(() => {
    window.__rivtoDemo.reactEditor.blockContextMenu.register({
      id: "test.live-child",
      title: "Child is ready",
      isAvailable: ({ reactPanel, blockId }) => {
        const child = reactPanel.blocks.getChildIds(blockId)[0];
        return !!child && reactPanel.blocks.getBlockNode(child)?.content === "Ready";
      },
      execute: () => {},
    });
  });
  await menu(page, ids.parent);
  const action = page.getByRole("menuitem", { name: "Child is ready" });
  await expect(action).toHaveCount(0);
  await page.evaluate(
    (id) => window.__rivtoDemo.editor.blocks.updateBlock(id, { content: "Ready" }),
    ids.child,
  );
  await expect(action).toBeVisible();
});

test("deleting a nested block from its menu keeps undo available", async ({ page }) => {
  const ids = await seed(page);
  await page.evaluate(() => window.__rivtoDemo.editor.history.clear());
  await menu(page, ids.child);
  await page.getByRole("menuitem", { name: "Delete", exact: true }).click();
  await expect(page.locator(`[data-block-id="${ids.child}"]`)).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(page.locator(`[data-block-id="${ids.child}"]`).first()).toBeVisible();
});

test("HTML conversion is scoped to the source block type and preserves widget data", async ({
  page,
}) => {
  const { parent } = await seed(page);
  await menu(page, parent);
  await expect(page.getByRole("menuitem", { name: /Convert to (safe|unsafe) HTML/i })).toHaveCount(
    0,
  );
  await page.keyboard.press("Escape");
  const widget = await page.evaluate(() => {
    const { editor } = (window as unknown as Demo).__rivtoDemo;
    return editor.blocks.insertBlock({
      type: "html",
      content: "<p>Convertible widget</p>",
      props: { label: "Convertible", count: 5 },
      listProps: { checked: true },
    });
  });
  const block = page.locator(`[data-block-id="${widget.id}"]`).first();
  await menu(page, widget.id);
  await expect(page.getByRole("menuitem", { name: "Convert to safe HTML" })).toHaveCount(0);
  await page.getByRole("menuitem", { name: "Convert to unsafe HTML" }).click();
  await expect(block.getByRole("button", { name: "Edit Unsafe HTML" })).toHaveAttribute(
    "data-html-access",
    "disabled",
  );
  await menu(page, widget.id);
  await expect(page.getByRole("menuitem", { name: "Convert to unsafe HTML" })).toHaveCount(0);
  await page.getByRole("menuitem", { name: "Convert to safe HTML" }).click();
  await expect(block).toHaveAttribute("data-block-type", "html");
  const restored = await page.evaluate(
    (id) => (window as unknown as Demo).__rivtoDemo.editor.blocks.getBlockNode(id),
    widget.id,
  );
  expect(restored).toMatchObject({
    id: widget.id,
    content: widget.content,
    props: widget.props,
    listProps: widget.listProps,
  });
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(block).toHaveAttribute("data-block-type", "unsafe-html");
});

test("menu colors selected subtrees, retains child colors, and supports keyboard actions", async ({
  page,
}) => {
  const ids = await seed(page);
  await page.evaluate(({ parent, child, other }) => {
    const { editor } = (window as unknown as Demo).__rivtoDemo;
    editor.blocks.updateBlock(child, {
      listProps: { style: { background: { color: "#fcdddd" } } },
    });
    editor.selection.set({
      type: "selection",
      blocks: [parent, other].map((id) => ({ id, start: 0, end: -1 })),
      anchorBlockId: parent,
      focusBlockId: other,
    });
  }, ids);
  await menu(page, ids.parent);
  await expect(page.getByRole("group", { name: "Block background" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Background", exact: true })).toHaveCount(0);
  await expect(page.getByRole("menu").getByRole("separator")).toHaveCount(4);
  await page.getByRole("button", { name: "blue", exact: true }).click();
  await expect(page.getByRole("menu").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "blue", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  for (const id of [ids.parent, ids.other]) {
    const block = page.locator(`[data-block-id="${id}"]`).first();
    await expect(block).toHaveCSS("border-radius", "12px");
    await expect(block).toHaveAttribute("data-block-background", "#dce9fd");
  }
  await expect(page.locator(`[data-block-id="${ids.child}"]`).first()).toHaveAttribute(
    "data-block-background",
    "#fcdddd",
  );
  const handle = page
    .locator(`[data-block-id="${ids.parent}"] > .rivto-block-row .block-handle`)
    .first();
  const noColor = page.getByRole("button", { name: "No color", exact: true });
  await noColor.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(`[data-block-id="${ids.parent}"]`).first()).not.toHaveAttribute(
    "data-block-background",
    "#dce9fd",
  );
  await expect(page.getByRole("menu").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(handle).toBeFocused();
});

test("custom background uses the centered preset check and keeps the menu open", async ({
  page,
}) => {
  const ids = await seed(page);
  await menu(page, ids.parent);
  const picker = page.getByLabel("Custom background color");
  await expect(picker).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Default", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "No color", exact: true }).focus();
  await page.keyboard.press("Tab");
  await expect(picker).toBeFocused();
  await expect(page.getByRole("menuitem", { name: "gray", exact: true })).toHaveCount(0);
  await picker.fill("#123456");
  await expect(page.locator(`[data-block-id="${ids.parent}"]`).first()).toHaveAttribute(
    "data-block-background",
    "#123456",
  );
  await expect(picker).toHaveValue("#123456");
  await expect(page.locator(".block-color-custom")).toHaveAttribute("data-selected", "true");
  const mark = page.locator(".block-color-custom-check");
  await expect(mark).toBeVisible();
  await expect(mark).toHaveClass(/lucide-check/);
  await expect(page.locator(".block-color-custom-palette")).toBeVisible();
  await page
    .getByRole("menu")
    .first()
    .evaluate((menu) => {
      for (const animation of menu.getAnimations({ subtree: true })) {
        animation.finish();
      }
    });
  const circleBounds = (await page.locator(".block-color-custom").boundingBox())!;
  const markBounds = (await mark.boundingBox())!;
  expect(
    Math.abs(markBounds.x + markBounds.width / 2 - circleBounds.x - circleBounds.width / 2),
  ).toBeLessThanOrEqual(1);
  expect(
    Math.abs(markBounds.y + markBounds.height / 2 - circleBounds.y - circleBounds.height / 2),
  ).toBeLessThanOrEqual(1);
  const customSize = await iconSize(mark);
  await page.getByRole("button", { name: "red", exact: true }).click();
  await expect(page.getByRole("menu").first()).toBeVisible();
  const presetMark = page
    .getByRole("button", { name: "red", exact: true })
    .locator("svg.lucide-check");
  const presetSize = await iconSize(presetMark);
  expect(customSize).toEqual(presetSize);
  await picker.fill("#123456");
  await expect(mark).toBeVisible();
});

test("matching custom backgrounds are selected by their color and alpha", async ({ page }) => {
  const ids = await seed(page);
  await page.evaluate(({ parent, other }) => {
    const { editor } = (window as unknown as Demo).__rivtoDemo;
    editor.blocks.updateBlock(parent, {
      listProps: { style: { background: { color: "#a1b2c3" } } },
    });
    editor.blocks.updateBlock(other, {
      listProps: { style: { background: { color: "#A1B2C3" } } },
    });
    editor.selection.set({
      type: "selection",
      blocks: [parent, other].map((id) => ({ id, start: 0, end: -1 })),
      anchorBlockId: parent,
      focusBlockId: other,
    });
  }, ids);
  await menu(page, ids.parent);
  await expect(page.getByLabel("Custom background color")).toHaveValue("#a1b2c3");
  await expect(page.locator(".block-color-custom")).toHaveAttribute("data-selected", "true");
  await page.evaluate(({ other }) => {
    const { editor } = (window as unknown as Demo).__rivtoDemo;
    editor.blocks.updateBlock(other, {
      listProps: { style: { background: { color: "#a1b2c380" } } },
    });
  }, ids);
  await expect(page.locator(".block-color-custom")).not.toHaveAttribute("data-selected", "true");
});

test("custom background opacity and no color keep the menu open", async ({ page }) => {
  const ids = await seed(page);
  await page.evaluate((id) => {
    const { editor } = (window as unknown as Demo).__rivtoDemo;
    editor.blocks.updateBlock(id, {
      listProps: { style: { text: { color: "#18436c" }, future: { value: "kept" } } },
    });
  }, ids.parent);
  await menu(page, ids.parent);
  const picker = page.getByLabel("Custom background color");
  const block = page.locator(`[data-block-id="${ids.parent}"]`).first();
  await picker.fill("#123456");
  await expect(block).toHaveAttribute("data-block-background", "#123456");
  await expect(block.locator(".rivto-block-content").first()).toHaveCSS(
    "color",
    "rgb(24, 67, 108)",
  );
  await expect
    .poll(() =>
      page.evaluate((id) => {
        const { editor } = (window as unknown as Demo).__rivtoDemo;
        return editor.blocks.getBlockNode(id)?.listProps.style;
      }, ids.parent),
    )
    .toMatchObject({ future: { value: "kept" } });
  const opacity = page.getByRole("slider", { name: "Background opacity" });
  await expect(opacity).toHaveAttribute("aria-valuenow", "100");
  await expect(page.locator('.block-color-alpha [data-slot="slider-range"]')).toHaveCSS(
    "background-color",
    "rgba(0, 0, 0, 0)",
  );
  await page.getByRole("button", { name: "purple", exact: true }).focus();
  await page.keyboard.press("Tab");
  await expect(opacity).toBeFocused();
  await page.keyboard.press("Home");
  await expect(block).toHaveAttribute("data-block-background", "#12345600");
  await page.keyboard.press("ArrowRight");
  await expect(opacity).toHaveAttribute("aria-valuenow", "1");
  await page.keyboard.press("End");
  await expect(block).toHaveAttribute("data-block-background", "#123456");
  const track = page.locator(".block-color-alpha [data-slot=slider-track]");
  const bounds = (await track.boundingBox())!;
  await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await expect(opacity).toHaveAttribute("aria-valuenow", /^(49|50)$/);
  const alpha = Math.round((Number(await opacity.getAttribute("aria-valuenow")) / 100) * 255)
    .toString(16)
    .padStart(2, "0");
  await expect(block).toHaveAttribute("data-block-background", `#123456${alpha}`);
  await picker.fill("#654321");
  await expect(block).toHaveAttribute("data-block-background", `#654321${alpha}`);
  await page.getByRole("button", { name: "No color", exact: true }).click();
  await expect(block).toHaveAttribute("data-block-background", "#00000000");
  await expect(block.locator(".rivto-block-content").first()).toHaveCSS(
    "color",
    "rgb(24, 67, 108)",
  );
  await expect(page.getByRole("menu").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "No color", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.locator(".block-color-custom-check")).toHaveCount(0);
  await expect(page.getByRole("menuitem", { name: "Default", exact: true })).toHaveCount(0);
});

test("recursive collapse keeps a visible halo and expand restores hidden descendants", async ({
  page,
}) => {
  const ids = await seed(page);
  await menu(page, ids.parent);
  await page.getByRole("menuitem", { name: "Collapse subtree", exact: true }).click();
  const handle = page
    .locator(`[data-block-id="${ids.parent}"] > .rivto-block-row .block-handle`)
    .first();
  await page.mouse.move(5, 5);
  await expect(handle).toHaveCSS("opacity", "1");
  await expect(handle).toHaveAttribute("data-collapsed", "true");
  await menu(page, ids.parent);
  await page.getByRole("menuitem", { name: "Expand whole subtree", exact: true }).click();
  await expect(
    page.locator(`[data-block-id="${ids.child}"] [data-block-content]`).last(),
  ).toBeVisible();
});

test("copy embedding pastes a reference without copying or modifying its source", async ({
  page,
  browserName,
  context,
}) => {
  if (browserName === "chromium") {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  }
  const ids = await seed(page);
  await menu(page, ids.parent);
  await page.getByRole("menuitem", { name: "Copy block embedding", exact: true }).click();
  const destination = page.locator(`[data-block-id="${ids.other}"] [data-block-content]`).first();
  await destination.click();
  await page.keyboard.press("End");
  await page.keyboard.press("ControlOrMeta+v");
  await expect
    .poll(() =>
      page.evaluate((id) => {
        const { editor } = (window as unknown as Demo).__rivtoDemo;
        return editor.blocks
          .getBlocks()
          .some((block) => block.type === "embedding" && block.props.targetBlockId === id);
      }, ids.parent),
    )
    .toBe(true);
  await expect(page.locator(`[data-block-id="${ids.parent}"]`).first()).toBeVisible();
});

for (const repeat of [0, 200]) {
  test(`menu opening and recursive action stay local, repeat=${repeat}`, async ({ page }) => {
    test.setTimeout(120_000);
    const ids = await seed(page, repeat);
    await page.evaluate(() => {
      const runtime = window as unknown as Demo & { forestReads: number };
      runtime.forestReads = 0;
      const blocks = runtime.__rivtoDemo.reactEditor.blocks;
      const original = blocks.getBlocks.bind(blocks);
      blocks.getBlocks = () => {
        runtime.forestReads++;
        return original();
      };
    });
    await menu(page, ids.parent);
    await expect(
      page.getByRole("menuitem", { name: "Expand whole subtree", exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => (window as unknown as { forestReads: number }).forestReads),
    ).toBe(0);
    await page.getByRole("menuitem", { name: "Collapse subtree", exact: true }).click();
    await expect(
      page.locator(`[data-block-id="${ids.parent}"] > .rivto-block-row .block-handle`).first(),
    ).toHaveAttribute("data-collapsed", "true");
  });
}

test("Space keeps native handle activation without starting a drag", async ({ page }) => {
  const ids = await seed(page);
  const handle = page
    .locator(`[data-block-id="${ids.parent}"] > .rivto-block-row .block-handle`)
    .first();
  await handle.focus();
  await expect(handle).toHaveAttribute("aria-roledescription", "draggable");
  await page.keyboard.press("Space");
  await expect(page.locator("[data-dragging]")).toHaveCount(0);
  await expect(page.locator('[data-journal-document="today"] [data-panel-root]')).toHaveAttribute(
    "data-panel-root",
    ids.parent,
  );
});

test("multi-block list changes and Cut preserve undo", async ({ page, context, browserName }) => {
  if (browserName === "chromium") {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  }
  const ids = await seed(page);
  await page.evaluate(({ parent, other }) => {
    const { editor } = (window as unknown as Demo).__rivtoDemo;
    editor.selection.set({
      type: "selection",
      blocks: [parent, other].map((id) => ({ id, start: 0, end: -1 })),
      anchorBlockId: parent,
      focusBlockId: other,
    });
  }, ids);
  await menu(page, ids.parent);
  await page.getByRole("menuitem", { name: "List style", exact: true }).hover();
  await page.getByRole("menuitemcheckbox", { name: "Checkboxes", exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(({ parent, other }) => {
        const { editor } = (window as unknown as Demo).__rivtoDemo;
        return [parent, other].map((id) => editor.blocks.getBlockNode(id)?.listProps.type);
      }, ids),
    )
    .toEqual(["checkbox", "checkbox"]);
  await menu(page, ids.parent);
  await page.getByRole("menuitem", { name: "Cut", exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate((ids) => {
        const { editor } = (window as unknown as Demo).__rivtoDemo;
        return [ids.parent, ids.other, ids.child].some((id) => editor.blocks.hasBlock(id));
      }, ids),
    )
    .toBe(false);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(page.locator(`[data-block-id="${ids.parent}"]`).first()).toBeVisible();
  await expect(page.locator(`[data-block-id="${ids.other}"]`).first()).toBeVisible();
});

test("the same context actions work inside an edgeless card", async ({ page }) => {
  const ids = await seed(page);
  await page.getByRole("button", { name: "Edgeless", exact: true }).first().click();
  await expect(page.locator(".edgeless-card").first()).toBeVisible();
  await menu(page, ids.parent);
  await page.getByLabel("Custom background color").fill("#123456");
  const opacity = page.getByRole("slider", { name: "Background opacity" });
  await expect(opacity).toHaveAttribute("aria-valuenow", "100");
  await expect(opacity).not.toHaveAttribute("data-disabled");
  await opacity.focus();
  await page.keyboard.press("Home");
  await expect(page.locator(`[data-block-id="${ids.parent}"]`).first()).toHaveAttribute(
    "data-block-background",
    "#12345600",
  );
  await page.keyboard.press("Escape");
  await menu(page, ids.parent);
  await page.getByRole("menuitem", { name: "Collapse subtree", exact: true }).click();
  await expect(
    page.locator(`[data-block-id="${ids.parent}"] > .rivto-block-row .block-handle`).first(),
  ).toHaveAttribute("data-collapsed", "true");
});

test("an open edgeless block menu reflects changes to a nested block", async ({ page }) => {
  const ids = await seed(page);
  await page.getByRole("button", { name: "Edgeless", exact: true }).first().click();
  await page.evaluate(() => {
    window.__rivtoDemo.reactEditor.blockContextMenu.register({
      id: "test.edgeless-live-child",
      title: "Child is ready",
      isAvailable: ({ reactPanel, blockId }) => {
        const child = reactPanel.blocks.getChildIds(blockId)[0];
        return !!child && reactPanel.blocks.getBlockNode(child)?.content === "Ready";
      },
      execute: () => {},
    });
  });
  await menu(page, ids.parent);
  const action = page.getByRole("menuitem", { name: "Child is ready" });
  await expect(action).toHaveCount(0);
  await page.evaluate(
    (id) => window.__rivtoDemo.editor.blocks.updateBlock(id, { content: "Ready" }),
    ids.child,
  );
  await expect(action).toBeVisible();
});

for (const [repeat, edgeless] of [
  [0, false],
  [200, false],
  [0, true],
] as const) {
  test(`editing text keeps only its own handle accented and visible, repeat=${repeat}, edgeless=${edgeless}`, async ({
    page,
  }) => {
    const ids = await seed(page, repeat);
    if (edgeless) {
      await page.getByRole("button", { name: "Edgeless", exact: true }).first().click();
    }
    const child = page.locator(`[data-block-id="${ids.child}"] > .rivto-block-row`).first();
    const handle = child.locator(".block-handle");
    const parentHandle = page
      .locator(`[data-block-id="${ids.parent}"] > .rivto-block-row .block-handle`)
      .first();
    await child.locator("[data-block-content]").first().click();
    await page.mouse.move(5, 5);
    await expect(handle).toHaveCSS("opacity", "1");
    await expect(handle.locator(".block-handle-grip")).toHaveCSS("color", "rgb(80, 56, 179)");
    const icon = handle.locator(".block-handle-icon");
    await expect(icon).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(icon).not.toHaveCSS("box-shadow", "none");
    await expect(parentHandle.locator(".block-handle-icon")).toHaveCSS(
      "background-color",
      "rgba(0, 0, 0, 0)",
    );
    await expect(parentHandle).toHaveCSS("opacity", "0");
    await handle.focus();
    await expect(handle).toHaveCSS("color", "rgb(85, 85, 105)");
    await expect(icon).toHaveCSS("box-shadow", "none");
    await page.locator(`[data-block-id="${ids.other}"] [data-block-content]`).first().click();
    await page.mouse.move(5, 5);
    await expect(handle).toHaveCSS("opacity", "0");
  });
}
