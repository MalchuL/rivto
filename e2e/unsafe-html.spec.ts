import { expect, test, type Frame, type Locator, type Page } from "@playwright/test";
import type { DocumentEditorAPI } from "@chulane/rivto";
import { attachedFrame, htmlSample } from "./fixtures/html-widget";
import type { getSideBlockPage } from "../demo/src/editor-sides/side-block-page";
import { insertDemoPageBlock } from "./fixtures/demo-page";

interface DemoWindow extends Window {
  __rivtoDemo: {
    editor: DocumentEditorAPI;
    getSideBlockPage: typeof getSideBlockPage;
  };
}

/**
 * Finds the current sandbox inside one unsafe block occurrence.
 *
 * @param iframe - Locator for the iframe in the desired occurrence.
 * @returns The attached frame after it receives its node snapshot.
 * @throws If the iframe is unavailable or its snapshot does not arrive.
 */
async function unsafeFrame(iframe: Locator): Promise<Frame> {
  const frame = await attachedFrame(iframe);
  await expect
    .poll(() =>
      frame.evaluate(() => Boolean((window as { rivto?: { node?: unknown } }).rivto?.node)),
    )
    .toBe(true);
  return frame;
}

/**
 * Finds an authored Page block by its original text prefix.
 *
 * The authored scope stays the same when the demo switches to Edgeless.
 *
 * @param page - Page containing the demo editor.
 * @param prefix - Unique beginning of the target's content.
 * @returns The target ID and current text, or undefined if the block is missing.
 */
async function targetBlock(page: Page, prefix: string) {
  return page.evaluate((text) => {
    const { editor, getSideBlockPage } = (window as unknown as DemoWindow).__rivtoDemo;
    const pageRoot = getSideBlockPage(editor.getDocument());
    const blocks = pageRoot
      ? editor.blocks.getBlock(pageRoot.pageRootId)?.children
      : editor.blocks.getBlocks();
    const block = blocks?.find((block) => block.content.startsWith(text));
    return block && { id: block.id, content: block.content };
  }, prefix);
}

/**
 * Reads the current text of an authored Page block.
 *
 * @param page - Page containing the demo editor.
 * @param prefix - Unique beginning of the target's content.
 * @returns Its current text, or undefined if the block is missing.
 */
async function targetContent(page: Page, prefix: string): Promise<string | undefined> {
  return (await targetBlock(page, prefix))?.content;
}

/**
 * Changes the permission through the block's edit UI.
 *
 * @param host - Unsafe block occurrence.
 * @param enabled - Permission to apply on save.
 * @returns The editor has closed with the selected permission.
 */
async function setAccess(host: Locator, enabled: boolean): Promise<void> {
  await host.getByRole("button", { name: "Edit Unsafe HTML" }).click();
  const checkbox = host.getByRole("checkbox", {
    name: "Allow this HTML to read and modify editor blocks",
  });
  if (enabled) {
    await checkbox.check();
  } else {
    await checkbox.uncheck();
  }
  await host.getByRole("button", { name: "Done" }).click();
}

/** Methods used by the test source to queue a change followed by a forged write. */
interface UnsafeTestBridge {
  /**
   * Waits for the widget's first snapshot.
   *
   * @returns The current widget content after it arrives.
   */
  ready(): Promise<{ content: string }>;
  /**
   * Changes the widget's own source.
   *
   * @param content - Replacement source.
   * @returns The source update has been posted.
   */
  setContent(content: string): void;
  /** Panel-scoped bridge operations. */
  panel: {
    blocks: {
      /**
       * Requests a content change in the current panel.
       *
       * @param id - Target block ID.
       * @param content - Replacement content.
       * @returns Resolves with the result or rejects if permission was revoked.
       */
      setContent(id: string, content: string): Promise<unknown>;
    };
  };
}

/**
 * Changes source from inside the iframe and attempts an immediately following write.
 *
 * @param frame - Authorized widget frame.
 * @param targetId - ID of the block the script tries to overwrite.
 * @returns Both messages have been sent to the host.
 */
async function sendSourceChangeAndWrite(frame: Frame, targetId: string): Promise<void> {
  await frame.evaluate(async (id) => {
    const bridge = (window as unknown as { rivto: UnsafeTestBridge }).rivto;
    const node = await bridge.ready();
    bridge.setContent(`${node.content}<!-- changed -->`);
    void bridge.panel.blocks.setContent(id, "Forged after source change").catch(() => {});
  }, targetId);
}

/**
 * Confirms that a source change revokes an existing grant before a queued write.
 *
 * @param page - Demo page.
 * @param host - Unsafe block occurrence.
 * @param target - Unchanged text of the preceding block.
 * @param targetId - ID of that preceding block.
 * @returns The revoked grant and unchanged target have been observed.
 */
async function verifySourceRevocation(
  page: Page,
  host: Locator,
  target: string,
  targetId: string,
): Promise<void> {
  await setAccess(host, true);
  await expect(host.getByRole("button", { name: "Edit Unsafe HTML" })).toHaveAccessibleDescription(
    "Editor access is enabled for this HTML.",
  );
  let frame = await unsafeFrame(host.locator("iframe"));
  await sendSourceChangeAndWrite(frame, targetId);
  const widgetId = await host.getAttribute("data-block-id");
  await expect
    .poll(() =>
      page.evaluate((id) => {
        const { editor } = (window as unknown as DemoWindow).__rivtoDemo;
        return id
          ? editor.blocks.getBlockNode(id)?.content.endsWith("<!-- changed -->")
          : undefined;
      }, widgetId),
    )
    .toBe(true);
  // A closed source port can discard its pending request before the host receives it.
  await expect(
    host.getByRole("button", { name: "Edit Unsafe HTML" }),
  ).not.toHaveAccessibleDescription("Editor access is enabled for this HTML.");
  expect(await targetContent(page, target)).toBe(target);
  frame = await unsafeFrame(host.locator("iframe"));
  await frame.getByRole("button", { name: "Append Unsafe!!!" }).click();
  await expect(host.getByRole("alert")).toContainText("requested editor access");
  expect(await targetContent(page, target)).toBe(target);
}

for (const [sample, target] of [
  ["unsafe-panel", "Panel example target"],
  ["unsafe-editor", "Editor example target"],
]) {
  test(`${sample} requires opt-in and supports undo`, async ({ page }) => {
    await page.goto("/");
    const host = await htmlSample(page, sample);
    await host.scrollIntoViewIfNeeded();
    let frame = await unsafeFrame(host.locator("iframe"));
    const targetId = (await targetBlock(page, target))?.id;
    if (!targetId) {
      throw new Error("Missing target block");
    }
    const editIcon = host.getByRole("button", { name: "Edit Unsafe HTML" }).locator("svg");
    await expect(editIcon).toHaveClass(/lucide-code-xml/);
    expect(await targetContent(page, target)).toBe(target);
    await frame.getByRole("button", { name: "Append Unsafe!!!" }).click();
    await expect(editIcon).toHaveClass(/lucide-triangle-alert/);
    await expect(host.getByRole("alert")).toContainText("requested editor access");
    expect(
      await frame.evaluate(() => (window as unknown as { rivto: { panel: unknown } }).rivto.panel),
    ).toBeNull();
    await setAccess(host, true);
    await expect(
      host.getByRole("button", { name: "Edit Unsafe HTML" }),
    ).toHaveAccessibleDescription("Editor access is enabled for this HTML.");
    const enabledButton = host.getByRole("button", { name: "Edit Unsafe HTML" });
    await expect(enabledButton).toHaveText("");
    await expect(enabledButton).toHaveCSS("width", "24px");
    await expect(editIcon).toHaveClass(/lucide-code-xml/);
    frame = await unsafeFrame(host.locator("iframe"));
    await frame.getByRole("button", { name: "Append Unsafe!!!" }).click();
    await expect.poll(() => targetContent(page, target)).toBe(`${target} Unsafe!!!`);
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect.poll(() => targetContent(page, target)).toBe(target);
    await setAccess(host, false);
    frame = await unsafeFrame(host.locator("iframe"));
    await frame.getByRole("button", { name: "Append Unsafe!!!" }).click();
    await expect(host.getByRole("alert")).toContainText("requested editor access");
    expect(await targetContent(page, target)).toBe(target);
    await verifySourceRevocation(page, host, target, targetId);
  });
}

/**
 * Pans the canvas until the seeded HTML card is mounted.
 *
 * @param viewport - Edgeless viewport receiving the wheel input.
 * @returns The card's initial pan has been applied.
 */
async function panToHtmlCard(viewport: Locator): Promise<void> {
  const expectedPan = await viewport.evaluate((root) => {
    const editor = (window as unknown as DemoWindow).__rivtoDemo.editor;
    const card = editor.elements.getElementNodes().find((item) => {
      const id = item.props.startBlockId;
      return (
        item.type === "block" &&
        typeof id === "string" &&
        editor.blocks.getBlockNode(id)?.content === "## HTML widgets"
      );
    });
    if (!card) {
      throw new Error("Missing HTML card");
    }
    const zoom = Number(root.getAttribute("data-edgeless-zoom")) || 1;
    const x = Number(root.getAttribute("data-edgeless-pan-x")) || 0;
    const y = Number(root.getAttribute("data-edgeless-pan-y")) || 0;
    const destination = { x: 100 - card.frame.x * zoom, y: 100 - card.frame.y * zoom };
    root.dispatchEvent(
      new WheelEvent("wheel", {
        deltaX: x - destination.x,
        deltaY: y - destination.y,
        bubbles: true,
        cancelable: true,
      }),
    );
    return destination;
  });
  await expect
    .poll(async () => Number(await viewport.getAttribute("data-edgeless-pan-y")))
    .toBeCloseTo(expectedPan.y);
}

/**
 * Pans a mounted widget into view, accounting for asynchronous card height changes.
 *
 * @param viewport - Canvas viewport receiving wheel input.
 * @param host - Mounted unsafe block occurrence.
 * @returns The widget is within the viewport.
 */
async function panToWidget(viewport: Locator, host: Locator): Promise<void> {
  await expect(host).toBeAttached();
  await expect
    .poll(
      async () => {
        const box = await host.boundingBox();
        const canvas = await viewport.boundingBox();
        if (!box || !canvas) {
          return false;
        }
        if (box.x > canvas.x && box.y > canvas.y && box.y < canvas.y + canvas.height - 150) {
          return true;
        }
        await viewport.evaluate(
          (root, delta) =>
            root.dispatchEvent(
              new WheelEvent("wheel", {
                deltaX: delta.x,
                deltaY: delta.y,
                bubbles: true,
                cancelable: true,
              }),
            ),
          { x: box.x - canvas.x - 140, y: box.y - canvas.y - 100 },
        );
        return false;
      },
      { timeout: 15000 },
    )
    .toBe(true);
}

test("unsafe block works inside an edgeless card", async ({ page }) => {
  await page.goto("/");
  await page.locator('[data-editor-mode="edgeless"]').click();
  const host = await htmlSample(page, "unsafe-panel");
  const viewport = page.locator(".edgeless-viewport");
  await panToHtmlCard(viewport);
  await panToWidget(viewport, host);
  await setAccess(host, true);
  const frame = await unsafeFrame(host.locator("iframe"));
  await frame.getByRole("button", { name: "Append Unsafe!!!" }).click();
  await expect
    .poll(() => targetContent(page, "Panel example target"))
    .toBe("Panel example target Unsafe!!!");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(() => targetContent(page, "Panel example target")).toBe("Panel example target");
});

test("an access attempt during initial script execution shows a warning", async ({ page }) => {
  await page.goto("/");
  await insertDemoPageBlock(page, {
    type: "unsafe-html",
    content: "<p>Startup access</p><script>window.attempt = rivto.reactEditor;</script>",
    id: "startup-unsafe-example",
  });
  const host = page.locator('[data-block-id="startup-unsafe-example"]');
  await host.scrollIntoViewIfNeeded();
  const edit = host.getByRole("button", { name: "Edit Unsafe HTML" });
  await expect(edit.getByRole("alert")).toContainText("requested editor access");
  await expect(edit).toHaveAttribute("data-html-access", "denied");
  await expect.poll(() => edit.evaluate((el) => el.clientWidth)).toBeGreaterThan(100);
  await expect
    .poll(() => edit.evaluate((el) => el.scrollWidth - el.clientWidth))
    .toBeLessThanOrEqual(1);
  const frame = await unsafeFrame(host.locator("iframe"));
  expect(
    await frame.evaluate(() => (window as unknown as { attempt: unknown }).attempt),
  ).toBeNull();
});

test("long unsafe HTML lines scroll inside the inline and fullscreen code fields", async ({
  page,
}) => {
  await page.goto("/");
  const host = await htmlSample(page, "unsafe-panel");
  await host.getByRole("button", { name: "Edit Unsafe HTML" }).click();
  await host.getByRole("textbox", { name: "HTML source" }).fill("x".repeat(3000));
  for (const pane of [host, page.getByRole("dialog")]) {
    const actions = pane.getByRole("group", { name: "HTML editor actions" });
    await expect(actions.getByRole("button")).toHaveCount(4);
    await expect(actions.getByRole("button", { name: "Close", exact: true })).toHaveCSS(
      "border-radius",
      "0px",
    );
    await expect(actions.getByRole("button", { name: "Done" })).toHaveText("Done");
    await expect(pane.locator(".html-source-editor")).toHaveCSS("border-radius", "12px");
    await expect(pane.locator(".cm-editor").first()).toHaveCSS("border-radius", "10px");
    const scroller = pane.locator(".cm-scroller").first();
    await expect
      .poll(() =>
        scroller.evaluate((el) => {
          el.scrollLeft = 400;
          return el.scrollLeft;
        }),
      )
      .toBeGreaterThan(0);
    expect(await pane.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    if (pane === host) {
      await host.getByRole("button", { name: "Expand HTML editor" }).click();
    }
  }
  const dialog = page.getByRole("dialog", { name: "HTML source" });
  await expect(dialog).toHaveClass(/rivto-block-modal-content/);
  await dialog.getByRole("checkbox").check();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(host.getByRole("button", { name: "Expand HTML editor" })).toBeFocused();
  await expect(host.getByRole("textbox", { name: "HTML source" })).toHaveText("x".repeat(3000));
  await expect(host.getByRole("checkbox")).toBeChecked();
  await host.getByRole("button", { name: "Close", exact: true }).click();
  await host.getByRole("button", { name: "Edit Unsafe HTML" }).click();
  await expect(host.getByRole("checkbox")).not.toBeChecked();
});

test("fullscreen JSON editors stay top-aligned when one document grows", async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 800 });
  await page.goto("/");
  const host = await htmlSample(page, "unsafe-panel");
  await host.getByRole("button", { name: "Edit Unsafe HTML" }).click();
  await host.getByRole("button", { name: "Expand HTML editor" }).click();
  const dialog = page.getByRole("dialog");
  const props = dialog
    .locator(".cm-editor")
    .filter({ has: page.getByRole("textbox", { name: "Widget props" }) });
  const listProps = dialog
    .locator(".cm-editor")
    .filter({ has: page.locator('[aria-label="List props"]') });
  const before = await listProps.boundingBox();
  expect(before).not.toBeNull();
  await dialog
    .getByRole("textbox", { name: "Widget props" })
    .fill(Array(40).fill("1234").join("\n"));
  await expect
    .poll(async () => (await props.boundingBox())?.height ?? 0)
    .toBeGreaterThan(before!.height);
  const taller = (await props.boundingBox())!;
  const shorter = (await listProps.boundingBox())!;
  expect(shorter.x).toBeGreaterThanOrEqual(taller.x + taller.width);
  expect(shorter.y).toBeCloseTo(taller.y, 0);
  expect(shorter.height).toBeCloseTo(before!.height, 2);
});

test("draft preview has no editor access even for an approved widget", async ({ page }) => {
  await page.goto("/");
  const host = await htmlSample(page, "unsafe-panel");
  await setAccess(host, true);
  await host.getByRole("button", { name: "Edit Unsafe HTML" }).click();
  await expect(host.getByRole("checkbox")).toBeChecked();
  await host.getByRole("button", { name: "Preview", exact: true }).click();
  const frame = await unsafeFrame(
    host.getByRole("region", { name: "HTML preview" }).locator("iframe"),
  );
  expect(
    await frame.evaluate(() => {
      const { rivto } = window as unknown as {
        rivto: { context: { preview: boolean } };
      };
      return [rivto.context.preview, "panel" in rivto, "reactEditor" in rivto];
    }),
  ).toEqual([true, false, false]);
});

for (const repeat of [0, 200]) {
  test(`unsafe HTML permissions survive mode changes and the document override, repeat=${repeat}`, async ({
    page,
  }) => {
    await page.goto(`/?repeat=${repeat}`);
    const approved = await htmlSample(page, "unsafe-panel");
    const other = await htmlSample(page, "unsafe-editor");
    const toggle = page.getByRole("checkbox", { name: "Allow editor access for all unsafe HTML" });
    await setAccess(approved, true);
    await page.locator('[data-editor-mode="edgeless"]').click();
    await panToHtmlCard(page.locator(".edgeless-viewport"));
    await expect(
      approved.getByRole("button", { name: "Edit Unsafe HTML" }),
    ).toHaveAccessibleDescription("Editor access is enabled for this HTML.");
    await page.locator('[data-editor-mode="block"]').click();
    const enabled = "Editor access is enabled for this HTML.";
    await expect(
      approved.getByRole("button", { name: "Edit Unsafe HTML" }),
    ).toHaveAccessibleDescription(enabled);
    await toggle.check();
    await expect(
      other.getByRole("button", { name: "Edit Unsafe HTML" }),
    ).toHaveAccessibleDescription(enabled);
    await other.getByRole("button", { name: "Edit Unsafe HTML" }).click();
    await expect(other.getByText("Editor access is allowed for this document.")).toBeVisible();
    await other.getByRole("button", { name: "Done" }).click();
    await toggle.uncheck();
    await expect(
      other.getByRole("button", { name: "Edit Unsafe HTML" }),
    ).not.toHaveAccessibleDescription(enabled);
    await expect(
      approved.getByRole("button", { name: "Edit Unsafe HTML" }),
    ).toHaveAccessibleDescription(enabled);
  });
}

/**
 * Restores the same persisted unsafe block into a freshly seeded demo document.
 *
 * @param page - Browser tab with a loaded demo editor.
 * @returns The editor button for the restored block.
 */
async function restoreUnsafeBlock(page: Page) {
  await insertDemoPageBlock(
    page,
    {
      id: "persistent-unsafe-example",
      type: "unsafe-html",
      content: "<p>Original</p>",
    },
    true,
  );
  return page.locator('[data-block-id="persistent-unsafe-example"]');
}

test("individual permissions survive reload, synchronize tabs and stay revoked after Undo", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await setAccess(await restoreUnsafeBlock(page), true);
  await page.reload();
  const host = await restoreUnsafeBlock(page);
  const edit = host.getByRole("button", { name: "Edit Unsafe HTML" });
  const enabled = "Editor access is enabled for this HTML.";
  await expect(edit).toHaveAccessibleDescription(enabled);
  const peer = await context.newPage();
  await peer.goto("/");
  const other = await restoreUnsafeBlock(peer);
  await expect(other.getByRole("button", { name: "Edit Unsafe HTML" })).toHaveAccessibleDescription(
    enabled,
  );
  await setAccess(other, false);
  await expect(edit).not.toHaveAccessibleDescription(enabled);
  await setAccess(host, true);
  await page.evaluate(() => {
    const editor = (window as unknown as DemoWindow).__rivtoDemo.editor;
    editor.blocks.updateBlock("persistent-unsafe-example", { content: "<p>Changed</p>" });
    editor.history.undo();
  });
  await expect(edit).not.toHaveAccessibleDescription(enabled);
  await expect(
    other.getByRole("button", { name: "Edit Unsafe HTML" }),
  ).not.toHaveAccessibleDescription(enabled);
});

test("document override survives reload and covers new and edited unsafe HTML", async ({
  page,
}) => {
  await page.goto("/");
  const toggle = page.getByRole("checkbox", { name: "Allow editor access for all unsafe HTML" });
  await toggle.check();
  await page.reload();
  await expect(toggle).toBeChecked();
  const host = await restoreUnsafeBlock(page);
  const enabled = "Editor access is enabled for this HTML.";
  const button = host.getByRole("button", { name: "Edit Unsafe HTML" });
  await expect(button).toHaveAccessibleDescription(enabled);
  await page.evaluate(() =>
    (window as unknown as DemoWindow).__rivtoDemo.editor.blocks.updateBlock(
      "persistent-unsafe-example",
      { content: "<p>Updated</p>" },
    ),
  );
  await expect(host.locator("iframe").contentFrame().locator("p")).toHaveText("Updated");
  await expect(button).toHaveAccessibleDescription(enabled);
  await toggle.uncheck();
  await expect(button).not.toHaveAccessibleDescription(enabled);
});
