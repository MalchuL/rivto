/** Placement, spacing and virtualization of side blocks relative to their anchor rows. */
import { expect, test } from "@playwright/test";
import { expectAligned } from "../../fixtures/side-blocks/side-block";
import type { SideBlockDemoWindow } from "../../fixtures/side-blocks/types";

test("the default demo aligns both notes and releases the right reservation on deletion", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const today = page.locator('[data-journal-document="today"]');
  const surface = today.locator(".page-surface").first();
  await expect(surface).toHaveCSS("min-height", "160px");
  const left = today.locator('[data-side-block-placement="left"]');
  const right = today.locator('[data-side-block-placement="right"]');
  await expect(left).toBeVisible();
  await expect(right).toBeVisible();
  await expect(left.getByRole("textbox", { name: "Markdown block content" })).toHaveText(
    "A note on the left.",
  );
  await expect(right.getByRole("textbox", { name: "Markdown block content" })).toHaveText(
    "A note on the right.",
  );
  const paper = (await surface.boundingBox())!;
  const leftBox = (await left.boundingBox())!;
  const rightBox = (await right.boundingBox())!;
  expect(leftBox.x + leftBox.width).toBeLessThanOrEqual(paper.x);
  expect(rightBox.x).toBeGreaterThanOrEqual(paper.x + paper.width);
  const anchor = today.locator(".page-surface [data-block-id]").first();
  await expectAligned(anchor, left);
  await expectAligned(anchor, right, "top");
  const contents = today.locator(".page-surface [data-block-content]").filter({
    hasText:
      /A weekend outdoors|A few plans for slowing down|A morning with the birds|Take the long path by the water|The lake is usually quiet/,
  });
  await expect(contents).toHaveCount(5);
  await expect(contents.first()).toContainText("A weekend outdoors");
  await expect(contents.nth(4)).toContainText("The lake is usually quiet");
  /**
   * Measures the authored section after it enters the browser's rendering range.
   *
   * @returns Block rectangles in document coordinates, independent of scrolling to the notes.
   */
  const readPageLayout = async () => {
    await contents.nth(3).scrollIntoViewIfNeeded();
    await expect
      .poll(async () => (await contents.first().boundingBox())?.height)
      .toBeGreaterThan(30);
    await expect
      .poll(async () => (await contents.nth(3).boundingBox())?.height)
      .toBeGreaterThan(30);
    return contents.evaluateAll((elements) =>
      elements.map((element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        return { x: x + window.scrollX, y: y + window.scrollY, width, height };
      }),
    );
  };
  const before = await readPageLayout();
  await left.getByRole("textbox", { name: "Markdown block content" }).fill("Updated left note");
  await right.getByRole("textbox", { name: "Markdown block content" }).fill("Updated right note");
  await expect(left.getByRole("textbox", { name: "Markdown block content" })).toHaveText(
    "Updated left note",
  );
  await expect(right.getByRole("textbox", { name: "Markdown block content" })).toHaveText(
    "Updated right note",
  );
  await left.locator("[data-side-note]").hover();
  await left.getByRole("button", { name: "Delete note" }).click();
  await right.locator("[data-side-note]").hover();
  await right.getByRole("button", { name: "Delete note" }).click();
  await expect(today.locator("[data-side-block-id]")).toHaveCount(0);
  const after = await readPageLayout();
  const released = before[0]!.y - after[0]!.y;
  expect(released).toBeGreaterThan(0);
  for (const [index, box] of after.entries()) {
    const original = before[index]!;
    expect(box).toEqual({ ...original, y: original.y - released });
  }
});

test("the demo stacks side notes after the page on a narrow viewport", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 900 });
  await page.goto("/");
  const today = page.locator('[data-journal-document="today"]');
  const surface = today.locator(".page-surface").first();
  await expect(surface).toBeVisible();
  const surfaceBounds = (await surface.boundingBox())!;
  const boxes = [];
  for (const placement of ["left", "right"]) {
    const side = today.locator(`[data-side-block-placement="${placement}"]`);
    await expect(side).toBeVisible();
    const bounds = (await side.boundingBox())!;
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(375);
    await expect(side.getByRole("textbox", { name: "Markdown block content" })).toBeVisible();
    expect(bounds.y).toBeGreaterThanOrEqual(surfaceBounds.y + surfaceBounds.height);
    boxes.push(bounds);
  }
  const anchor = today.locator(".page-surface [data-block-id]").first();
  await expect.poll(() => anchor.evaluate((el: HTMLElement) => el.style.marginBottom)).toBe("");
  boxes.sort((first, second) => first.y - second.y);
  expect(boxes[1]!.y).toBeGreaterThanOrEqual(boxes[0]!.y + boxes[0]!.height);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("left and right remain on their physical sides in RTL", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  await page.evaluate(() => {
    document.documentElement.dir = "rtl";
  });
  const today = page.locator('[data-journal-document="today"]');
  const paper = today.locator(".page-surface").first();
  const left = today.locator('[data-side-block-placement="left"]');
  const right = today.locator('[data-side-block-placement="right"]');
  await expect(left).toBeVisible();
  await expect(right).toBeVisible();
  await expect
    .poll(async () => {
      const surfaceBox = await paper.boundingBox();
      const leftBox = await left.boundingBox();
      const rightBox = await right.boundingBox();
      return (
        !!surfaceBox &&
        !!leftBox &&
        !!rightBox &&
        leftBox.x + leftBox.width <= surfaceBox.x &&
        rightBox.x >= surfaceBox.x + surfaceBox.width
      );
    })
    .toBe(true);
});

test("reserves room for a growing right note and a full-width note", async ({ page }) => {
  await page.goto("/?sideBlocks=1");
  const document = page.locator('[data-journal-document="today"]');
  const contents = document.locator("[data-block-content]");
  const first = contents.first();
  const following = contents.nth(1);
  await first.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" /side");
  await page.locator('[data-slash-command="side-note.right"]').click();
  const rightNote = document.locator("[data-side-note]");
  await expect(rightNote).toBeVisible();
  await rightNote
    .getByRole("textbox", { name: "Markdown block content" })
    .fill("A lightweight side note");
  const before = await following.boundingBox();
  await rightNote
    .getByRole("textbox", { name: "Markdown block content" })
    .evaluate((element: HTMLTextAreaElement) => {
      element.style.height = "240px";
    });
  await expect.poll(async () => (await rightNote.boundingBox())?.height).toBeGreaterThan(240);
  await expect
    .poll(async () => {
      const next = await following.boundingBox();
      const note = await rightNote.boundingBox();
      return next && note && before && next.y > before.y
        ? next.y - note.y - note.height
        : -Infinity;
    })
    .toBeGreaterThanOrEqual(-1);

  await rightNote.hover();
  await rightNote.getByRole("button", { name: "Delete note" }).click();
  await first.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" /full");
  await page.locator('[data-slash-command="side-note.full"]').click();
  const full = document.locator('[data-side-block-placement="center"]');
  await expect(full).toBeVisible();
  await expect
    .poll(async () => {
      const item = await full.boundingBox();
      const next = await following.boundingBox();
      return item && next ? next.y - (item.y + item.height) : -Infinity;
    })
    .toBeGreaterThanOrEqual(-1);
  await full.locator("[data-side-note]").hover();
  await full.getByRole("button", { name: "Delete note" }).click();
  await expect(full).toHaveCount(0);
  const block = first.locator("xpath=ancestor::*[@data-block-id][1]");
  await expect
    .poll(() => block.evaluate((element: HTMLElement) => element.style.marginBottom))
    .toBe("");
});

test("a full-width flow item does not reserve vertical space", async ({ page }) => {
  await page.goto("/?test_features=1&sideBlocks=1");
  const today = page.locator('[data-journal-document="today"]');
  const following = today.locator("[data-block-content]").nth(1);
  await expect(following).toBeVisible();
  await page.getByRole("checkbox", { name: "Nesting lines" }).uncheck();
  const noteId = await page.evaluate(() => {
    const demo = (window as SideBlockDemoWindow).__rivtoDemo;
    const editor = demo.editor;
    const { pageRootId } = demo.getSideBlockPage(editor.getDocument())!;
    return demo.createEditableSideBlock(editor, {
      blockAnchorId: editor.blocks.getChildIds(pageRootId)[0]!,
      type: "note",
      columnId: "overlay",
      container: {
        type: "demo.side-note-container",
        children: [{ type: "paragraph", content: "Full-width flow" }],
      },
    }).id;
  });
  const note = today.locator(`[data-side-block-id="${noteId}"]`);
  const input = note.getByRole("textbox", { name: "Markdown block content" });
  await expect(note).toBeVisible();
  const before = await following.evaluate(
    (element) => element.getBoundingClientRect().top + window.scrollY,
  );
  await input.fill("Long note\n".repeat(16));
  await expect.poll(async () => (await note.boundingBox())?.height).toBeGreaterThan(240);
  const after = await following.evaluate(
    (element) => element.getBoundingClientRect().top + window.scrollY,
  );
  expect(Math.abs(after - before)).toBeLessThan(2);
  const inputBounds = (await input.boundingBox())!;
  const followingBounds = (await following.boundingBox())!;
  const x = Math.max(inputBounds.x, followingBounds.x) + 1;
  const y = Math.max(inputBounds.y, followingBounds.y) + 1;
  expect(x).toBeLessThan(
    Math.min(inputBounds.x + inputBounds.width, followingBounds.x + followingBounds.width),
  );
  expect(y).toBeLessThan(
    Math.min(inputBounds.y + inputBounds.height, followingBounds.y + followingBounds.height),
  );
  const followingText = await following.textContent();
  await page.mouse.click(x, y);
  await expect(input).toBeFocused();
  await page.keyboard.type("!");
  await expect(input).toContainText("!");
  await expect(following).toHaveText(followingText!);
});

/**
 * Creates an expanded parent with one child, a note anchored to the parent and a following sibling.
 *
 * @param placement - Position of the note relative to the expanded block.
 * @returns ID of the new parent in the demo page.
 */
function createParentWithNote(placement: "right" | "full"): string {
  const { editor, getSideBlockPage, createEditableSideBlock } = (window as SideBlockDemoWindow)
    .__rivtoDemo;
  const { pageRootId } = getSideBlockPage(editor.getDocument())!;
  const parent = editor.blocks.insertBlock(
    {
      type: "paragraph",
      content: "Parent",
      children: [{ type: "paragraph", content: "Child" }],
    },
    { parentId: pageRootId },
  );
  editor.blocks.insertBlock(
    { type: "paragraph", content: "Following sibling" },
    { parentId: pageRootId },
  );
  createEditableSideBlock(editor, {
    blockAnchorId: parent.id,
    type: "note",
    columnId: placement === "full" ? "after" : "right",
    container: {
      type: "demo.side-note-container",
      children: [{ type: "paragraph", content: "Note" }],
    },
  });
  return parent.id;
}

for (const placement of ["right", "full"] as const) {
  test(`reserves space after the complete subtree for a ${placement} note`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto("/?sideBlocks=1");
    const today = page.locator('[data-journal-document="today"]');
    await expect(today.locator(".page-surface [data-block-content]").first()).toBeVisible();
    const id = await page.evaluate(createParentWithNote, placement);
    const anchor = today.locator(`[data-block-id="${id}"]`).first();
    const row = anchor.locator(":scope > .rivto-block-row");
    const children = anchor.locator(":scope > .rivto-block-children");
    const note = today.locator("[data-side-block-id]");
    const following = today
      .getByText("Following sibling", { exact: true })
      .locator("xpath=ancestor::*[@data-block-id][1]");
    await expect(note).toBeVisible();
    await note.evaluate((item) => {
      item.style.height = "300px";
    });
    /**
     * Measures the gap between the following sibling and the tall card's bottom.
     *
     * @returns Signed gap in CSS pixels after the current layout pass.
     */
    const checkReservation = async () => {
      const next = (await following.boundingBox())!;
      const card = (await note.boundingBox())!;
      return next.y - card.y - card.height;
    };
    await row.evaluate((element) => {
      element.scrollIntoView({ block: "center", behavior: "instant" });
    });
    await expect(row).toBeInViewport({ ratio: 1 });
    await expect.poll(checkReservation).toBeCloseTo(4, 0);
    const bounds = (await row.boundingBox())!;
    expect((await children.boundingBox())!.y - bounds.y - bounds.height).toBeLessThan(10);
    if (placement === "full") {
      await expect
        .poll(async () => {
          const block = (await anchor.boundingBox())!;
          return (await note.boundingBox())!.y - block.y - block.height;
        })
        .toBeCloseTo(0, 0);
    }
    await row.locator("[data-collapse-toggle]").click();
    await expect(children).toBeHidden();
    await expect.poll(checkReservation).toBeCloseTo(4, 0);
  });
}

test("centers isolated reserve and flow frames on their own anchor rows", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/?test_features=1&sideBlocks=1");
  const today = page.locator('[data-journal-document="today"]');
  await expect(today.locator("[data-block-content]").first()).toBeVisible();
  const fixtures = await page.evaluate(() => {
    const demo = (window as SideBlockDemoWindow).__rivtoDemo;
    const editor = demo.editor;
    const { pageRootId } = demo.getSideBlockPage(editor.getDocument())!;
    return (["reserve", "flow"] as const).map((spacing, index) => {
      const anchor = editor.blocks.insertBlock(
        {
          type: "paragraph",
          content: `${spacing} anchor`,
          children: Array.from({ length: 3 }, (_, childIndex) => ({
            type: "paragraph",
            content: `${spacing} child ${childIndex}`,
          })),
        },
        { parentId: pageRootId },
      );
      const note = demo.createEditableSideBlock(editor, {
        blockAnchorId: anchor.id,
        type: "note",
        columnId: index === 0 ? "left" : "left-notes",
        container: {
          type: "demo.side-note-container",
          children: [{ type: "paragraph", content: `${spacing} note` }],
        },
      });
      return { blockAnchorId: anchor.id, noteId: note.id };
    });
  });

  for (const fixture of fixtures) {
    const anchor = today.locator(`[data-block-id="${fixture.blockAnchorId}"]`).first();
    const row = anchor.locator(":scope > .rivto-block-row");
    const note = today.locator(`[data-side-block-id="${fixture.noteId}"]`);
    await expect(note).toBeVisible();
    await expect
      .poll(async () => {
        const anchorBounds = await anchor.boundingBox();
        const rowBounds = await row.boundingBox();
        return anchorBounds && rowBounds ? anchorBounds.height - rowBounds.height : -Infinity;
      })
      .toBeGreaterThan(40);
    await expectAligned(anchor, note);
    if (fixture === fixtures[0]) {
      await expect
        .poll(async () => {
          const item = await note.boundingBox();
          const bounds = await row.boundingBox();
          const margin = await anchor.evaluate((element) => parseFloat(element.style.marginTop));
          return item && bounds ? margin - (bounds.y - item.y) : -Infinity;
        })
        .toBeGreaterThanOrEqual(-1);
    }
  }
});

test("centers the stock one-row note frame and visible card on its anchor row", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const today = page.locator('[data-journal-document="today"]');
  const anchor = today.locator("[data-block-id]").first();
  const note = today.locator('[data-side-block-placement="left"]');
  const card = note.locator("[data-side-block-card]");
  await expect(card).toHaveCount(1);
  await expectAligned(anchor, note);
  await expectAligned(anchor, card);
});

test("stacks multiple side blocks without overlap and reserves space for a later item", async ({
  page,
}) => {
  await page.goto("/?test_features=1&sideBlocks=1");
  const today = page.locator('[data-journal-document="today"]');
  await expect(today.locator("[data-block-content]").first()).toBeVisible();
  const noteIds = await page.evaluate(() => {
    const demo = (window as SideBlockDemoWindow).__rivtoDemo;
    const editor = demo.editor;
    const { pageRootId } = demo.getSideBlockPage(editor.getDocument())!;
    const blockAnchorId = editor.blocks.getChildIds(pageRootId)[0]!;
    return ["First", "Second"].map(
      (text) =>
        demo.createEditableSideBlock(editor, {
          blockAnchorId,
          type: "note",
          columnId: "right",
          container: {
            type: "demo.side-note-container",
            children: [{ type: "paragraph", content: text }],
          },
        }).id,
    );
  });
  const first = today.locator(`[data-side-block-id="${noteIds[0]}"]`);
  const second = today.locator(`[data-side-block-id="${noteIds[1]}"]`);
  await expect(first).toBeVisible();
  await expect(second).toBeVisible();
  await expect
    .poll(async () => {
      const left = await first.boundingBox();
      const right = await second.boundingBox();
      return left && right ? right.y - (left.y + left.height) : -Infinity;
    })
    .toBeGreaterThanOrEqual(0);
  const following = today.locator("[data-block-content]").nth(1);
  await expect
    .poll(async () => {
      const item = await second.boundingBox();
      const next = await following.boundingBox();
      return item && next ? next.y - (item.y + item.height) : -Infinity;
    })
    .toBeGreaterThanOrEqual(-1);
});

test("keeps side content attached when its anchor moves", async ({ page }) => {
  await page.goto("/?test_features=1&sideBlocks=1");
  const today = page.locator('[data-journal-document="today"]');
  await expect(today.locator("[data-block-content]").first()).toBeVisible();
  const ids = await page.evaluate(() => {
    const demo = (window as SideBlockDemoWindow).__rivtoDemo;
    const editor = demo.editor;
    const { pageRootId } = demo.getSideBlockPage(editor.getDocument())!;
    const [anchor, next] = editor.blocks.getChildIds(pageRootId);
    const note = demo.createEditableSideBlock(editor, {
      blockAnchorId: anchor!,
      type: "note",
      columnId: "right",
      container: {
        type: "demo.side-note-container",
        children: [{ type: "paragraph", content: "Move with anchor" }],
      },
    });
    return { anchor: anchor!, next: next!, noteId: note.id };
  });
  const anchor = today.locator(`[data-block-id="${ids.anchor}"]`).first();
  const note = today.locator(`[data-side-block-id="${ids.noteId}"]`);
  await expect(note).toBeVisible();
  await expectAligned(anchor, note, "top");
  const previousTop = (await anchor.boundingBox())!.y;
  await page.evaluate(({ anchor, next }) => {
    const editor = (window as SideBlockDemoWindow).__rivtoDemo.editor;
    editor.blocks.moveBlocks([anchor], next, "after");
  }, ids);
  await expect.poll(async () => (await anchor.boundingBox())?.y).not.toBe(previousTop);
  await expectAligned(anchor, note, "top");
  await expect
    .poll(async () => {
      const endpoint = await note
        .locator("[data-side-block-connector] path")
        .evaluate((path: SVGPathElement) => {
          const point = path.getPointAtLength(path.getTotalLength());
          const matrix = path.getScreenCTM()!;
          return {
            x: point.x * matrix.a + point.y * matrix.c + matrix.e,
            y: point.x * matrix.b + point.y * matrix.d + matrix.f,
          };
        });
      const row = await anchor.locator(":scope > .rivto-block-row").boundingBox();
      return row
        ? Math.hypot(endpoint.x - row.x - row.width, endpoint.y - row.y - row.height / 2)
        : Infinity;
    })
    .toBeLessThan(2);
  await page.setViewportSize({ width: 1000, height: 700 });
  await expect(note).toHaveCSS("position", "static");
  await page.setViewportSize({ width: 1050, height: 700 });
  await expectAligned(anchor, note, "top");
});

test("places side blocks attached to different anchors without overlap", async ({ page }) => {
  await page.goto("/?test_features=1&sideBlocks=1");
  const today = page.locator('[data-journal-document="today"]');
  await expect(today.locator("[data-block-content]").first()).toBeVisible();
  const noteIds = await page.evaluate(() => {
    const demo = (window as SideBlockDemoWindow).__rivtoDemo;
    const editor = demo.editor;
    const { pageRootId } = demo.getSideBlockPage(editor.getDocument())!;
    return editor.blocks
      .getChildIds(pageRootId)
      .slice(0, 2)
      .map(
        (blockAnchorId, index) =>
          demo.createEditableSideBlock(editor, {
            blockAnchorId,
            type: "note",
            columnId: "right",
            container: {
              type: "demo.side-note-container",
              children: [{ type: "paragraph", content: `distinct-${index}` }],
            },
          }).id,
      );
  });
  const first = today.locator(`[data-side-block-id="${noteIds[0]}"]`);
  const second = today.locator(`[data-side-block-id="${noteIds[1]}"]`);
  await expect(first).toBeVisible();
  await expect(second).toBeVisible();
  await expect
    .poll(async () => {
      const before = await first.boundingBox();
      const after = await second.boundingBox();
      return before && after ? after.y - before.y - before.height : -Infinity;
    })
    .toBeGreaterThanOrEqual(0);
});

test("hides side content while a virtualized anchor is unmounted and restores it on return", async ({
  page,
}) => {
  await page.goto("/?test_features=1&sideBlocks=1");
  const today = page.locator('[data-journal-document="today"]');
  await expect(today.locator("[data-block-content]").first()).toBeVisible();
  const fixture = await page.evaluate(() => {
    const demo = (window as SideBlockDemoWindow).__rivtoDemo;
    const editor = demo.editor;
    const { pageRootId } = demo.getSideBlockPage(editor.getDocument())!;
    const pageRows = editor.blocks.getChildIds(pageRootId);
    const blockAnchorId = pageRows[0]!;
    let noteId = "";
    editor.history.batchUpdates(() => {
      let previous = pageRows.at(-1)!;
      for (let index = 0; index < 120; index += 1) {
        previous = editor.blocks.insertBlock(
          { type: "paragraph", content: `Virtual row ${index}` },
          editor.blocks.getInsertionDestinationAfter(previous),
        ).id;
      }
      noteId = demo.createEditableSideBlock(editor, {
        blockAnchorId,
        type: "note",
        columnId: "right",
        container: {
          type: "demo.side-note-container",
          children: [{ type: "paragraph", content: "virtual side note" }],
        },
      }).id;
    });
    return { blockAnchorId, noteId };
  });
  await page.getByRole("checkbox", { name: "Virtualize page" }).check();
  const anchor = today.locator(`[data-block-id="${fixture.blockAnchorId}"]`);
  const side = today.locator(`[data-side-block-id="${fixture.noteId}"]`);
  await anchor.scrollIntoViewIfNeeded();
  await expect(side).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(anchor).toHaveCount(0);
  await expect(side).toBeHidden();
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(anchor).toHaveCount(1);
  await expect(side).toBeVisible();
});
