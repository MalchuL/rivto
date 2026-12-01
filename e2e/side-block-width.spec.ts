import { expect, test, type Locator, type Page } from "@playwright/test";
import type { DocumentModel } from "@chulane/document-model";
import type { DocumentEditorAPI } from "@chulane/rivto";
import type { SideBlockPage, createEditableSideBlock } from "@chulane/rivto-react";

/** Side-block helpers exposed by the browser demo. */
interface SideBlockWidthDemo {
  /** Editor whose plugin data stores per-note width overrides. */
  readonly editor: DocumentEditorAPI;
  /** Creates a renderer-backed note inside the prepared storage root. */
  readonly createEditableSideBlock: typeof createEditableSideBlock;
  /** Reads the prepared page and storage identities. */
  readonly getSideBlockPage: (
    document: Pick<DocumentModel, "blocks" | "pluginData">,
  ) => SideBlockPage | undefined;
}

/** Window fixture installed by the demo route. */
interface SideBlockWidthWindow {
  /** Active editor and side-block helpers. */
  readonly __rivtoDemo: SideBlockWidthDemo;
}

/**
 * Reads a side-block record directly from the document snapshot.
 *
 * @param page - Browser page owning the active demo editor.
 * @param id - Stable side-block record identity.
 * @returns Persisted width and data, or undefined when the record is absent.
 */
async function readRecord(
  page: Page,
  id: string,
): Promise<{ readonly width?: number; readonly data: unknown } | undefined> {
  return page.evaluate((sideBlockId) => {
    const demo = (window as unknown as SideBlockWidthWindow).__rivtoDemo;
    return demo.editor.getDocument().getSnapshot().pluginData?.[
      `rivto.side-blocks.${sideBlockId}`
    ] as { width?: number; data: unknown } | undefined;
  }, id);
}

/**
 * Returns the rendered width after layout observers and React settle.
 *
 * @param note - Positioned side-note item.
 * @returns Current border-box width in CSS pixels.
 */
async function renderedWidth(note: Locator): Promise<number> {
  return note.evaluate((element) => element.getBoundingClientRect().width);
}

for (const placement of ["left", "right"] as const) {
  test(`resizes, cancels and undoes the ${placement} note from its outer edge`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto("/");
    const note = page.locator(
      `[data-journal-document="today"] [data-side-block-placement="${placement}"]`,
    );
    const handle = note.getByRole("separator", { name: `Resize ${placement} side note` });
    await expect(note).toBeVisible();
    await expect(handle).toHaveAttribute("aria-valuenow", "220");
    await expect.poll(() => renderedWidth(note)).toBeCloseTo(220, 0);
    const noteId = (await note.getAttribute("data-side-block-id"))!;
    const initialData = (await readRecord(page, noteId))!.data;

    const noteBounds = (await note.boundingBox())!;
    const handleBounds = (await handle.boundingBox())!;
    if (placement === "left") {
      expect(Math.abs(handleBounds.x + handleBounds.width / 2 - noteBounds.x)).toBeLessThan(2);
    } else {
      expect(
        Math.abs(handleBounds.x + handleBounds.width / 2 - (noteBounds.x + noteBounds.width)),
      ).toBeLessThan(2);
    }

    const outward = placement === "left" ? -40 : 40;
    await page.mouse.move(
      handleBounds.x + handleBounds.width / 2,
      handleBounds.y + handleBounds.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      handleBounds.x + handleBounds.width / 2 + outward,
      handleBounds.y + handleBounds.height / 2,
    );
    await expect.poll(() => renderedWidth(note)).toBeCloseTo(260, 0);
    expect((await readRecord(page, noteId))!.width).toBeUndefined();
    await page.mouse.up();
    await expect.poll(async () => (await readRecord(page, noteId))?.width).toBe(260);
    expect((await readRecord(page, noteId))!.data).toEqual(initialData);

    await page.evaluate(() =>
      (window as unknown as SideBlockWidthWindow).__rivtoDemo.editor.history.undo(),
    );
    await expect.poll(() => renderedWidth(note)).toBeCloseTo(220, 0);
    expect((await readRecord(page, noteId))!.width).toBeUndefined();

    const cancelBounds = (await handle.boundingBox())!;
    await handle.evaluate((element) => {
      const handleElement = element as HTMLElement;
      handleElement.addEventListener(
        "pointerdown",
        (event) => {
          handleElement.dataset.testPointerId = String(event.pointerId);
        },
        { once: true },
      );
    });
    await page.mouse.move(
      cancelBounds.x + cancelBounds.width / 2,
      cancelBounds.y + cancelBounds.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      cancelBounds.x + cancelBounds.width / 2 + outward / 2,
      cancelBounds.y + cancelBounds.height / 2,
    );
    await expect.poll(() => renderedWidth(note)).toBeCloseTo(240, 0);
    await handle.evaluate((element) => {
      const pointerId = Number((element as HTMLElement).dataset.testPointerId);
      element.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true, pointerId }));
    });
    await expect.poll(() => renderedWidth(note)).toBeCloseTo(220, 0);
    await page.mouse.up();
    expect((await readRecord(page, noteId))!.width).toBeUndefined();

    await handle.focus();
    await page.keyboard.press(placement === "left" ? "ArrowLeft" : "ArrowRight");
    await expect.poll(() => renderedWidth(note)).toBeCloseTo(230, 0);
    await expect.poll(async () => (await readRecord(page, noteId))?.width).toBe(230);
  });
}

test("keeps full and narrow notes on their host-defined layouts", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const fullId = await page.evaluate(() => {
    const demo = (window as unknown as SideBlockWidthWindow).__rivtoDemo;
    const document = demo.editor.getDocument();
    const { pageRootId } = demo.getSideBlockPage(document)!;
    return demo.createEditableSideBlock(demo.editor, {
      anchorId: document.blocks.getChildIds(pageRootId)[0]!,
      type: "note",
      placement: "full",
      width: 400,
      container: {
        type: "demo.side-note-container",
        children: [{ type: "paragraph", content: "Full width" }],
      },
    }).id;
  });
  const editor = page.locator('[data-journal-document="today"] [data-side-blocks-editor]');
  const full = editor.locator(`[data-side-block-id="${fullId}"]`);
  await expect(full).toBeVisible();
  await expect(full.getByRole("separator", { name: /Resize/ })).toHaveCount(0);
  await expect
    .poll(async () => {
      const editorBounds = await editor.boundingBox();
      const fullBounds = await full.boundingBox();
      return editorBounds && fullBounds
        ? Math.abs(editorBounds.width - fullBounds.width)
        : Infinity;
    })
    .toBeLessThan(2);

  await page.setViewportSize({ width: 375, height: 900 });
  for (const placement of ["left", "right"] as const) {
    const note = page.locator(
      `[data-journal-document="today"] [data-side-block-placement="${placement}"]`,
    );
    await expect(note).toHaveCSS("width", "343px");
    await expect(
      note.getByRole("separator", { name: `Resize ${placement} side note` }),
    ).toBeHidden();
  }
});

test("uses each side's actual viewport space in an offset host", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  await page.locator(".journal-stack").evaluate((host) => {
    (host as HTMLElement).style.marginLeft = "200px";
    (host as HTMLElement).style.marginRight = "0";
    window.dispatchEvent(new Event("resize"));
  });
  const left = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  const right = page.locator('[data-journal-document="today"] [data-side-block-placement="right"]');
  const leftHandle = left.getByRole("separator", { name: "Resize left side note" });
  const rightHandle = right.getByRole("separator", { name: "Resize right side note" });
  await expect.poll(() => renderedWidth(left)).toBeLessThan(200);
  await expect.poll(() => renderedWidth(right)).toBeCloseTo(220, 0);
  const constrainedWidth = await renderedWidth(left);
  await expect(leftHandle).toHaveAttribute("aria-valuenow", String(constrainedWidth));
  await expect(rightHandle).toHaveAttribute("aria-valuenow", "220");

  const leftId = (await left.getAttribute("data-side-block-id"))!;
  await leftHandle.focus();
  await page.keyboard.press("ArrowLeft");
  await expect.poll(() => renderedWidth(left)).toBeCloseTo(constrainedWidth, 5);
  expect((await readRecord(page, leftId))!.width).toBeUndefined();

  await rightHandle.focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => renderedWidth(right)).toBeCloseTo(230, 0);
});
