import { ROOT_BLOCK_SELECTOR } from "./dom-markers";
/**
 * Browser coverage for Markdown preview, source editing, and custom block commands.
 *
 * These tests exercise the React editor through the demo, including selection
 * preservation when document updates reach mounted editable blocks.
 *
 * @module
 */
import { expect, test } from "@playwright/test";
import {
  BLOCK_ROW_SELECTOR,
  BLOCK_ID_ATTRIBUTE,
  BLOCK_ID_SELECTOR,
  blockIdSelector,
  blockTypeSelector,
} from "./dom-markers";
import type { DocumentEditorAPI } from "@chulane/rivto";
import type { ReactEditor } from "@chulane/rivto-react";

const BLOCK_ANCESTOR_XPATH = `xpath=ancestor::*[@${BLOCK_ID_ATTRIBUTE}][1]`;
const MARKDOWN_CODE_EDITOR_CLASS = "markdown-code-editor";
const MARKDOWN_PREVIEW_CLASS = "markdown-preview";

test.beforeEach(async ({ page }) => {
  await page.goto("/?test_features=1");
});

test("renders plain writing text and keeps Markdown list syntax", async ({ page }) => {
  const ids = await page.evaluate(() => {
    const editor = (window as unknown as { __rivtoDemo: { editor: DocumentEditorAPI } }).__rivtoDemo
      .editor;
    return {
      plain: editor.blocks.insertBlock({ type: "paragraph", content: "Child 0-1" }).id,
      list: editor.blocks.insertBlock({ type: "paragraph", content: "- item" }).id,
    };
  });
  await expect(
    page.locator(blockIdSelector(ids.plain)).locator(`.${MARKDOWN_PREVIEW_CLASS} > p`),
  ).toHaveText("Child 0-1");
  await expect(
    page.locator(blockIdSelector(ids.list)).locator(`.${MARKDOWN_PREVIEW_CLASS} ul li`),
  ).toHaveText("item");
});

for (const mode of ["block", "edgeless"]) {
  test(`wraps long words in the Markdown editor on ${mode}`, async ({ page }) => {
    await page.locator(`[data-editor-mode="${mode}"]`).first().click();
    const id = await page.evaluate(
      () =>
        window.__rivtoDemo.editor.blocks.insertBlock({ type: "paragraph", content: "Start" }).id,
    );
    const block = page.locator(blockIdSelector(id)).first();
    const content = block.locator(".markdown-content");
    await content.evaluate((element) => {
      (element as HTMLElement).style.width = "80px";
    });
    const editor = block.locator(".markdown-editor");
    await editor.click();
    await editor.fill("UnbrokenTextThatMustWrapAcrossSeveralLines");
    await expect
      .poll(() => editor.evaluate((element) => element.scrollWidth - element.clientWidth))
      .toBeLessThanOrEqual(1);
    await expect
      .poll(() => editor.evaluate((element) => element.scrollHeight - element.clientHeight))
      .toBeLessThanOrEqual(1);
  });
}

test("shows single line breaks in the idle Markdown preview", async ({ page }) => {
  const id = await page.evaluate(() => {
    const editor = (window as unknown as { __rivtoDemo: { editor: DocumentEditorAPI } }).__rivtoDemo
      .editor;
    return editor.blocks.insertBlock({ type: "paragraph", content: "First **line**\nSecond line" })
      .id;
  });
  const paragraph = page.locator(blockIdSelector(id)).locator(".markdown-preview p");
  await expect(paragraph).toBeVisible();
  const lines = await paragraph.evaluate((element) => {
    const first = element.firstChild;
    const last = element.lastChild;
    if (!first || !last) {
      throw new Error("Expected both lines");
    }
    const range = document.createRange();
    range.selectNodeContents(first);
    const firstTop = range.getBoundingClientRect().top;
    range.selectNodeContents(last);
    return [firstTop, range.getBoundingClientRect().bottom];
  });
  const lineHeight = await paragraph.evaluate((element) =>
    parseFloat(getComputedStyle(element).lineHeight),
  );
  expect(lines[1]! - lines[0]!).toBeGreaterThan(lineHeight * 1.5);
});

test("highlights separate blocks independently when one source changes", async ({ page }) => {
  const ids = await page.evaluate(() => {
    const editor = (window as unknown as { __rivtoDemo: { editor: DocumentEditorAPI } }).__rivtoDemo
      .editor;
    return [
      editor.blocks.insertBlock({
        type: "paragraph",
        content: "```javascript\nconst first = 1;\n```",
      }).id,
      editor.blocks.insertBlock({
        type: "paragraph",
        content: "```python\ndef second():\n    return 2\n```",
      }).id,
    ];
  });
  const first = page.locator(blockIdSelector(ids[0]!));
  const second = page.locator(blockIdSelector(ids[1]!));
  await expect(first.locator("code.language-javascript .hljs-keyword")).toContainText("const");
  await expect(second.locator("code.language-python .hljs-keyword").first()).toHaveText("def");
  await page.evaluate((id) => {
    const editor = (window as unknown as { __rivtoDemo: { editor: DocumentEditorAPI } }).__rivtoDemo
      .editor;
    editor.blocks.updateBlock(id, { content: "```javascript\nlet changed = 3;\n```" });
  }, ids[0]!);
  await expect(first.locator("code.language-javascript .hljs-keyword")).toContainText("let");
  await expect(second.locator("code.language-python .hljs-keyword").first()).toHaveText("def");
});

for (const mode of ["block", "edgeless"]) {
  for (const repeat of [0, 200]) {
    test(`inline code keeps paragraph height while editing (${mode}, repeat=${repeat})`, async ({
      page,
    }) => {
      await page.goto(`/?test_features=1&repeat=${repeat}`);
      await page.locator(`[data-editor-mode="${mode}"]`).click();
      const preview = page
        .locator(".markdown-content")
        .filter({ has: page.locator(".markdown-preview p > code") })
        .first();
      const id = await preview.locator(BLOCK_ANCESTOR_XPATH).getAttribute(BLOCK_ID_ATTRIBUTE);
      if (!id) {
        throw new Error("Expected block ID");
      }
      const block = page
        .locator(blockIdSelector(id))
        .locator(`:scope > ${BLOCK_ROW_SELECTOR} .markdown-content`);
      const editor = block.locator(".markdown-editor");
      await block.scrollIntoViewIfNeeded();
      const before = await block.boundingBox();
      await editor.click();
      await expect(editor).toBeFocused();
      await expect(block.locator(".markdown-preview")).toHaveCount(0);
      await expect(editor).toContainText("`inline code`");
      expect((await block.boundingBox())?.height).toBe(before?.height);
      await editor.evaluate((element) => (element as HTMLElement).blur());
      await expect(block.locator(".markdown-preview p > code")).toHaveText("inline code");
      expect((await block.boundingBox())?.height).toBe(before?.height);
    });
  }
}

for (const width of [1280, 1281]) {
  for (const repeat of [0, 200]) {
    test(`plain text keeps its painted position on focus (width=${width}, repeat=${repeat})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/?test_features=1&repeat=${repeat}`);
      const editor = page
        .locator(".markdown-editor")
        .filter({ hasText: "Nested branch one owns several Markdown children." })
        .first();
      const content = editor.locator("..");
      // Settle deferred layout before comparing the text's painted position.
      await content.screenshot();
      const before = await content.screenshot();
      await editor.click();
      await expect(editor).toBeFocused();
      expect((await content.screenshot()).equals(before)).toBe(true);
      await editor.evaluate((element) => (element as HTMLElement).blur());
      expect((await content.screenshot()).equals(before)).toBe(true);
    });
  }
}

test("preserves an existing caret during an external text update", async ({ page }) => {
  const block = page.locator(blockTypeSelector("paragraph")).first();
  const id = await block.getAttribute(BLOCK_ID_ATTRIBUTE);
  if (!id) {
    throw new Error("Expected block ID");
  }
  const editor = block.locator("[data-block-content]");
  await editor.evaluate((element) => {
    (element as HTMLElement).focus();
    const text = element.firstChild;
    const selection = element.ownerDocument.getSelection();
    if (!text || !selection) {
      throw new Error("Expected editable text selection");
    }
    selection.setBaseAndExtent(text, 4, text, 4);
  });
  await page.evaluate((blockId) => {
    const runtime = (window as unknown as { __rivtoDemo: { editor: DocumentEditorAPI } })
      .__rivtoDemo.editor;
    runtime.blocks.updateBlock(blockId, { content: "Changed content" });
  }, id);
  await expect(editor).toHaveText("Changed content");
  expect(
    await editor.evaluate((element) => {
      const selection = element.ownerDocument.getSelection();
      const range = element.ownerDocument.createRange();
      if (!selection?.anchorNode || !element.contains(selection.anchorNode)) {
        return -1;
      }
      range.selectNodeContents(element);
      range.setEnd(selection.anchorNode, selection.anchorOffset);
      return range.toString().length;
    }),
  ).toBe(4);
});

test("shows full GFM at rest and raw source while editing", async ({ page }) => {
  const block = page.locator(blockTypeSelector("paragraph")).first();
  const editor = block.locator(`:scope > ${BLOCK_ROW_SELECTOR} .markdown-editor`);
  const preview = block.locator(`:scope > ${BLOCK_ROW_SELECTOR} .markdown-preview`);

  await expect(preview.locator("strong")).toHaveText("Rivto editor");
  await expect(editor).toHaveText("**Rivto editor**");
  await editor.click();
  await expect(editor).toBeFocused();
  await expect(preview).toHaveCount(0);

  const source = [
    "# Heading",
    "",
    "- [x] task",
    "",
    "| A | B |",
    "| - | - |",
    "| 1 | 2 |",
    "",
    "~~done~~",
    "",
    "```bash",
    'echo "hello"',
    "```",
    "",
    "```src/example.js",
    "const value = 42;",
    "```",
  ].join("\n");
  await editor.evaluate((element, value) => {
    element.textContent = value;
    element.dispatchEvent(
      new InputEvent("input", { bubbles: true, inputType: "insertText", data: value }),
    );
  }, source);
  await editor.evaluate((element) => (element as HTMLElement).blur());

  await expect(editor).not.toBeFocused();
  await expect(preview.locator("h1")).toHaveText("Heading");
  await expect(preview.locator('input[type="checkbox"]')).toBeChecked();
  await expect(preview.locator("table")).toBeVisible();
  await expect(preview.locator("del")).toHaveText("done");
  await expect(preview.locator(".markdown-code-label").nth(0)).toHaveText("bash");
  await expect(preview.locator("code.language-bash")).toContainText('echo "hello"');
  await expect(preview.locator(".markdown-code-label").nth(1)).toHaveText("src/example.js");
  await expect(preview.locator(".markdown-code-language").nth(0)).toHaveText("JavaScript");
  await expect(preview.locator("code.language-javascript .hljs-keyword")).toHaveText("const");
});

test("opens ordinary Markdown links and delegates custom protocols", async ({ page }) => {
  const block = page.locator(blockTypeSelector("paragraph")).first();
  const editor = block.locator(`:scope > ${BLOCK_ROW_SELECTOR} .markdown-editor`);
  const preview = block.locator(`:scope > ${BLOCK_ROW_SELECTOR} .markdown-preview`);
  await editor.click();
  await editor.evaluate((element) => {
    element.textContent = "[Browser](#markdown-target) [Local](chulane:page/example)";
    element.dispatchEvent(new InputEvent("input", { bubbles: true }));
    (element as HTMLElement).blur();
  });
  await page.evaluate(() => {
    window.addEventListener(
      "rivto:markdown-link",
      ((event: CustomEvent<string>) => {
        (window as typeof window & { markdownLink?: string }).markdownLink = event.detail;
      }) as EventListener,
      { once: true },
    );
  });

  await preview.getByRole("link", { name: "Browser" }).click();
  await expect(page).toHaveURL(/#markdown-target$/);
  await preview.getByRole("link", { name: "Local" }).click();
  await expect
    .poll(() =>
      page.evaluate(() => (window as typeof window & { markdownLink?: string }).markdownLink),
    )
    .toBe("chulane:page/example");
  await expect(page).toHaveURL(/#markdown-target$/);
});

test("scrolls Markdown code without opening the raw editor", async ({ page }) => {
  const block = page.locator(blockTypeSelector("paragraph")).first();
  const editor = block.locator(`:scope > ${BLOCK_ROW_SELECTOR} .markdown-editor`);
  const preview = block.locator(`:scope > ${BLOCK_ROW_SELECTOR} .markdown-preview`);

  await editor.click();
  await editor.evaluate((element) => {
    element.textContent = `\`\`\`text\n${"const value = 42; ".repeat(40)}\n\`\`\``;
    element.dispatchEvent(new InputEvent("input", { bubbles: true }));
    (element as HTMLElement).blur();
  });

  const code = preview.locator("pre");
  await expect
    .poll(() => code.evaluate((element) => element.scrollWidth - element.clientWidth))
    .toBeGreaterThan(100);
  const box = await code.boundingBox();
  if (!box) {
    throw new Error("Expected rendered code block");
  }
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(300, 0);

  await expect(preview).toBeVisible();
  await expect.poll(() => code.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);

  const sourceBeforeEdit = await editor.textContent();
  const editableCode = code.locator(".markdown-code-editor");
  await code.evaluate((element) => {
    element.scrollLeft = 0;
  });
  const codeBox = await editableCode.boundingBox();
  if (!codeBox) {
    throw new Error("Expected editable code");
  }
  await page.mouse.move(codeBox.x + 10, codeBox.y + codeBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(codeBox.x + 130, codeBox.y + codeBox.height / 2);
  await page.mouse.up();
  await expect(editableCode).toBeFocused();
  await expect(preview).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => getSelection()?.toString().length ?? 0))
    .toBeGreaterThan(0);
  await page.keyboard.insertText("Z");
  await page.keyboard.type("ABC");
  await expect(editableCode).toBeFocused();
  await expect.poll(() => editor.textContent()).toContain("ZABC");
  await expect
    .poll(async () => (await editor.textContent())?.length)
    .toBeLessThanOrEqual((sourceBeforeEdit?.length ?? 0) + 3);
});

test("preserves a newer Markdown edit when code input arrives before React rerenders", async ({
  page,
}) => {
  const block = page.locator(blockTypeSelector("paragraph")).first();
  const id = await block.getAttribute(BLOCK_ID_ATTRIBUTE);
  if (!id) {
    throw new Error("Expected block ID");
  }
  const editor = block.locator(`:scope > ${BLOCK_ROW_SELECTOR} .markdown-editor`);
  const code = block.locator(`.${MARKDOWN_CODE_EDITOR_CLASS}`);
  const source = "```text\nold\n```\n\nOriginal tail";
  const newer = "```text\nold\n```\n\nNewer tail";

  await page.evaluate(
    ({ blockId, content }) => {
      const core = (window as unknown as { __rivtoDemo: { editor: DocumentEditorAPI } }).__rivtoDemo
        .editor;
      core.blocks.updateBlock(blockId, { content });
    },
    { blockId: id, content: source },
  );
  await expect(code).toHaveText("old");

  // An external write and the existing input handler can run in one browser
  // turn. React has not committed a new callback yet, so this catches edits
  // built from the previous render's whole Markdown string.
  // If this fails, read the current block content inside updateCode before
  // replacing code; also recheck the fence position if earlier text shifted.
  await code.evaluate(
    (element, { blockId, content }) => {
      const core = (window as unknown as { __rivtoDemo: { editor: DocumentEditorAPI } }).__rivtoDemo
        .editor;
      core.blocks.updateBlock(blockId, { content });
      element.textContent = "edited";
      element.dispatchEvent(new InputEvent("input", { bubbles: true }));
    },
    { blockId: id, content: newer },
  );

  await expect(editor).toHaveText("```text\nedited\n```\n\nNewer tail");
});

test("filters typo queries, converts in place, and undoes query removal with conversion", async ({
  page,
}) => {
  const content = page
    .locator(
      `[data-journal-document="today"] > .page-surface ${ROOT_BLOCK_SELECTOR}[data-block-type="paragraph"] > ${BLOCK_ROW_SELECTOR} [data-block-content]`,
    )
    .last();
  const block = content.locator(BLOCK_ANCESTOR_XPATH);
  const id = await block.getAttribute(BLOCK_ID_ATTRIBUTE);
  if (!id) {
    throw new Error("Expected block ID");
  }

  await content.click();
  const editor = block.locator("[data-block-content]");
  const initial = await editor.textContent();
  await page.keyboard.press("End");
  await page.keyboard.type("/sloder");
  const menu = page.locator("[data-slash-menu]");
  await expect(menu).toBeVisible();
  await expect(menu.locator('[data-slash-command="type.demo.slider"]')).toBeVisible();
  await page.keyboard.press("Enter");

  const converted = page.locator(blockIdSelector(id));
  await expect(converted).toHaveAttribute("data-block-type", "demo.slider");
  await converted.locator("[data-block-content]").click();
  await expect(converted.locator("[data-block-content]")).toHaveText(initial ?? "");
  await expect(menu).toHaveCount(0);

  await page.keyboard.press("Control+z");
  await expect(converted).toHaveAttribute("data-block-type", "paragraph");
  await converted.locator("[data-block-content]").click();
  await expect(converted.locator("[data-block-content]")).toHaveText(`${initial}/sloder`);
});

test("updates slash search after a second slash", async ({ page }) => {
  const content = page.locator('[data-journal-document="today"] [data-block-content]').last();
  await content.click();
  await page.keyboard.press("End");
  await page.keyboard.type("//text");
  const menu = page.locator("[data-slash-menu]");
  await expect(menu.locator('[data-slash-command="type.paragraph"]')).toHaveAttribute(
    "data-active",
    "true",
  );
  await expect(menu.locator('[data-slash-command="type.demo.slider"]')).toHaveCount(0);
});

test("refreshes content-dependent slash availability while typing", async ({ page }) => {
  const id = await page.evaluate(() => {
    const { editor, reactEditor } = (
      window as unknown as {
        __rivtoDemo: { editor: DocumentEditorAPI; reactEditor: ReactEditor };
      }
    ).__rivtoDemo;
    reactEditor.slashCommands.register({
      id: "test.empty-content",
      title: "Empty content",
      isAvailable: ({ blockId, reactPanel }) => {
        const content = reactPanel.blocks.getBlockNode(blockId)?.content;
        return content !== undefined && /^\/[a-z]*$/.test(content);
      },
      execute: () => {},
    });
    return editor.blocks.insertBlock({ type: "paragraph", content: "" }).id;
  });
  const content = page.locator(blockIdSelector(id)).locator("[data-block-content]");
  await content.click();
  await page.keyboard.type("/");
  const command = page.locator('[data-slash-command="test.empty-content"]');
  await expect(command).toBeVisible();
  await page.keyboard.type("/");
  await expect(command).toHaveCount(0);
  await page.keyboard.press("Backspace");
  await expect(command).toBeVisible();
});

test("keeps a filtered slash menu beside the caret when it opens upward", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 600 });
  const id = await page.evaluate(() => {
    const editor = (
      window as unknown as {
        __rivtoDemo: { editor: DocumentEditorAPI };
      }
    ).__rivtoDemo.editor;
    return editor.blocks.insertBlock({ type: "paragraph", content: "" }).id;
  });
  const content = page.locator(`[data-block-id="${id}"] [data-block-content]`);
  await content.evaluate((element) => element.scrollIntoView({ block: "end" }));
  await content.click();
  await page.keyboard.type("/");
  const menu = page.locator("[data-slash-menu]");
  await expect(menu).toBeVisible();
  const full = (await menu.boundingBox())!;
  await page.keyboard.type("slider");
  await expect(menu.locator("[data-slash-command]")).toHaveCount(1);
  const filtered = (await menu.boundingBox())!;
  const caretTop = await content.evaluate((element) => {
    const selection = element.ownerDocument.getSelection()!;
    return selection.getRangeAt(0).getBoundingClientRect().top;
  });
  expect(full.height).toBeGreaterThan(filtered.height);
  expect(filtered.y).toBeGreaterThan(full.y);
  expect(Math.abs(filtered.y + filtered.height - caretTop)).toBeLessThan(12);
});

test("executes the highlighted command after grouped slash navigation", async ({ page }) => {
  const editor = page
    .locator(
      `[data-journal-document="today"] > .page-surface ${ROOT_BLOCK_SELECTOR}[data-block-type="paragraph"] > ${BLOCK_ROW_SELECTOR} [data-block-content]`,
    )
    .last();
  const block = editor.locator(BLOCK_ANCESTOR_XPATH);
  const id = await block.getAttribute(BLOCK_ID_ATTRIBUTE);
  if (!id) {
    throw new Error("Expected block ID");
  }
  const kanbanCount = await page.locator(blockTypeSelector("kanban")).count();

  await editor.click();
  await page.keyboard.press("End");
  await page.keyboard.type("/c");
  // Registration of embedding and TODO commands changes the result count.
  // Navigate the rendered groups to Delete rather than assume its old index.
  const options = page.locator("[data-slash-command]");
  const commandIds = await options.evaluateAll((items) =>
    items.map((item) => item.getAttribute("data-slash-command")),
  );
  const activeId = await page.locator("[data-active]").getAttribute("data-slash-command");
  const steps =
    (commandIds.indexOf("block.delete") - commandIds.indexOf(activeId) + commandIds.length) %
    commandIds.length;
  for (let index = 0; index < steps; index++) {
    await page.keyboard.press("ArrowDown");
  }
  await expect(page.locator("[data-active]")).toHaveAttribute("data-slash-command", "block.delete");
  await page.keyboard.press("Enter");

  await expect(page.locator(blockIdSelector(id))).toHaveCount(0);
  await expect(page.locator(blockTypeSelector("kanban"))).toHaveCount(kanbanCount);
});

test("Escape preserves slash text and custom controls update or select their block", async ({
  page,
}) => {
  const editor = page
    .locator(
      `[data-journal-document="today"] > .page-surface ${ROOT_BLOCK_SELECTOR}[data-block-type="paragraph"] > ${BLOCK_ROW_SELECTOR} [data-block-content]`,
    )
    .last();
  await editor.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" /count");
  await expect(page.locator("[data-slash-menu]")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-slash-menu]")).toHaveCount(0);
  await expect(editor).toContainText("/count");

  await page.keyboard.type(" /qq");
  await expect(page.locator("[data-slash-menu]")).toContainText("No matching commands");
  await page.keyboard.type("x");
  await expect(page.locator("[data-slash-menu]")).toHaveCount(0);
  await expect(editor).toContainText("/qqx");

  const counter = page.locator(`${BLOCK_ID_SELECTOR}${blockTypeSelector("demo.counter")}`);
  const button = counter.locator(".custom-counter-block");
  await expect(button).toHaveText("Count: 2");
  await button.click();
  await expect(button).toHaveText("Count: 3");
  await page.keyboard.press("Control+z");
  await expect(button).toHaveText("Count: 2");
  await page.keyboard.press("Control+y");
  await expect(button).toHaveText("Count: 3");
  await button.click({ modifiers: ["Control"] });
  await expect(counter).toHaveAttribute("data-block-selected", "true");
  await expect(button).toHaveText("Count: 3");
});

test("mouse slash execution creates a contentless Counter and undo restores dormant text", async ({
  page,
}) => {
  const content = page
    .locator(
      `[data-journal-document="today"] > .page-surface ${ROOT_BLOCK_SELECTOR}[data-block-type="paragraph"] > ${BLOCK_ROW_SELECTOR} [data-block-content]`,
    )
    .last();
  const block = content.locator(BLOCK_ANCESTOR_XPATH);
  const id = await block.getAttribute(BLOCK_ID_ATTRIBUTE);
  if (!id) {
    throw new Error("Expected block ID");
  }

  await content.click();
  const editor = block.locator("[data-block-content]");
  const initial = await editor.textContent();
  await page.keyboard.press("End");
  await page.keyboard.type(" /count");
  // Undo must work immediately after a renderer loses its editable element,
  // even when the deferred selection callback has not reached its next frame.
  await page.evaluate(() => {
    const original = window.requestAnimationFrame;
    window.requestAnimationFrame = (callback) =>
      original(() => {
        window.setTimeout(() => callback(performance.now()), 1000);
      });
  });
  await page.locator('[data-slash-command="type.demo.counter"]').click();
  const converted = page.locator(blockIdSelector(id));
  await expect(converted).toHaveAttribute("data-block-type", "demo.counter");
  await expect(converted.locator("[data-block-content]")).toHaveCount(0);

  await page.keyboard.press("Control+z");
  await expect(converted).toHaveAttribute("data-block-type", "paragraph");
  await converted.locator("[data-block-content]").click();
  await expect(converted.locator("[data-block-content]")).toHaveText(`${initial} /count`);
});

test("Slider property changes use editor history", async ({ page }) => {
  const slider = page.locator(
    `${BLOCK_ID_SELECTOR}${blockTypeSelector("demo.slider")} input[type="range"]`,
  );
  await expect(slider).toHaveValue("35");
  await slider.focus();
  await page.keyboard.press("ArrowRight");
  await expect(slider).toHaveValue("36");
  await page.keyboard.press("Control+z");
  await expect(slider).toHaveValue("35");
  await page.keyboard.press("Control+Shift+z");
  await expect(slider).toHaveValue("36");
});

test("Slider commits a drag as one history step", async ({ page }) => {
  const slider = page.locator(
    `${BLOCK_ID_SELECTOR}${blockTypeSelector("demo.slider")} input[type="range"]`,
  );
  await expect(slider).toHaveValue("35");
  await slider.scrollIntoViewIfNeeded();
  const box = await slider.boundingBox();
  if (!box) {
    throw new Error("Expected the slider to be visible");
  }
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width * 0.35, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.8, y, { steps: 12 });
  const dragged = Number(await slider.inputValue());
  expect(dragged).toBeGreaterThan(35);
  await page.mouse.up();
  await expect(slider).toHaveValue(String(dragged));
  await page.keyboard.press("Control+z");
  await expect(slider).toHaveValue("35");
});

test("aligns the drag handle with the first rendered Markdown line after changes", async ({
  page,
}) => {
  const id = await page.evaluate(() => {
    const editor = (window as unknown as { __rivtoDemo: { editor: DocumentEditorAPI } }).__rivtoDemo
      .editor;
    return editor.blocks.insertBlock({ type: "paragraph", content: "# Heading\n\nMore text" }).id;
  });
  const block = page.locator(blockIdSelector(id));
  const handle = block.locator(":scope > .rivto-block-row .block-handle");
  const check = async () => {
    await block.locator(":scope > .rivto-block-row").hover();
    await expect
      .poll(() =>
        block.evaluate((element) => {
          const handle = element.querySelector<HTMLElement>(
            ":scope > .rivto-block-row .block-handle",
          )!;
          const text = element.querySelector<HTMLElement>(".markdown-preview > :first-child")!;
          const handleBox = handle.getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(text.firstChild!);
          const textBox = range.getClientRects()[0]!;
          return Math.abs(
            handleBox.top + handleBox.height / 2 - (textBox.top + textBox.height / 2),
          );
        }),
      )
      .toBeLessThan(2);
  };
  await expect(handle).toHaveCount(1);
  await check();
  await page.evaluate((blockId) => {
    const editor = (window as unknown as { __rivtoDemo: { editor: DocumentEditorAPI } }).__rivtoDemo
      .editor;
    editor.blocks.updateBlock(blockId, { content: "Small text" });
  }, id);
  await expect(block.locator(".markdown-preview p")).toHaveText("Small text");
  await check();
});

test("aligns the drag handle with text from a custom block", async ({ page }) => {
  const id = await page.evaluate(() => {
    const editor = (window as unknown as { __rivtoDemo: { editor: DocumentEditorAPI } }).__rivtoDemo
      .editor;
    return editor.blocks.insertBlock({ type: "demo.counter", content: "" }).id;
  });
  const block = page.locator(blockIdSelector(id));
  const text = block.locator(".custom-counter-block");
  await text.evaluate((element) => {
    element.style.fontSize = "36px";
  });
  await block.locator(":scope > .rivto-block-row").hover();
  await expect
    .poll(() =>
      block.evaluate((element) => {
        const handle = element
          .querySelector<HTMLElement>(":scope > .rivto-block-row .block-handle")!
          .getBoundingClientRect();
        const text = element.querySelector(".custom-counter-block")!.firstChild!;
        const range = document.createRange();
        range.selectNodeContents(text);
        const line = range.getBoundingClientRect();
        return Math.abs(handle.top + handle.height / 2 - line.top - line.height / 2);
      }),
    )
    .toBeLessThan(2);
});
