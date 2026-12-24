/** Browser interaction with temporary cards and document-owned notes, including Page virtualization. */
import { expect, test, type Locator } from "@playwright/test";
import { BLOCK_GAP_PROPERTY } from "../packages/rivto-page/src/editor-sides/layout/dom/measure-side-column-layout";
import { expectPaintedBoundary } from "./drop-regions";
import type { DocumentEditorAPI } from "@chulane/rivto";
import {
  BLOCK_ID_ATTRIBUTE,
  BLOCK_ROW_SELECTOR,
  ROOT_BLOCK_SELECTOR,
  blockIdSelector,
} from "./dom-markers";

test("keeps a side note draft while scrolling its block out of the DOM and back", async ({
  page,
}) => {
  await page.goto("/?sideColumns=1&repeat=15");
  const thread = page.getByRole("region", { name: "Comment thread" });
  // Role queries exclude the inert thread. Track its input even while the anchor is absent.
  const note = page.getByPlaceholder("Reply to comment…");
  const journal = page.locator("[data-side-layout-content]");
  const anchorId = await journal
    .locator(ROOT_BLOCK_SELECTOR)
    .first()
    .getAttribute(BLOCK_ID_ATTRIBUTE);
  const anchor = journal.locator(blockIdSelector(anchorId!));
  const original = await note.elementHandle();

  // In Firefox a pending caret scroll after fill() can undo an immediate scrollTo().
  await note.click();
  await page.keyboard.type("Draft");
  await note.blur();
  await page.mouse.move(8, 8);

  // One wheel event can move less than the editor's overscan distance.
  await expect
    .poll(async () => {
      await page.mouse.wheel(0, 600);
      return anchor.count();
    })
    .toBe(0);
  await expect(note).toBeHidden();
  await expect(note).toBeAttached();
  await expect
    .poll(async () => {
      await page.mouse.wheel(0, -600);
      return page.evaluate(() => window.scrollY);
    })
    .toBe(0);

  await expect(anchor).toBeInViewport();
  await expect(note).toBeInViewport();
  await expect(note).toHaveValue("Draft");
  expect(await note.evaluate((input, previous) => input === previous, original)).toBe(true);
  const row = await anchor.locator(BLOCK_ROW_SELECTOR).first().boundingBox();
  // The thread now follows the top edge of its row, including after remount.
  expect((await thread.boundingBox())!.y).toBeCloseTo(row!.y, 0);
});

test("edits and resolves a comment without losing the reply draft", async ({ page }) => {
  await page.goto("/?sideColumns=1");
  const thread = page.getByRole("region", { name: "Comment thread" });
  const reply = thread.getByRole("textbox", { name: "Reply to comment" });
  await reply.fill("See you there");
  await reply.press("Enter");
  await expect(thread.getByText("See you there")).toBeVisible();
  await reply.fill("Unsent draft");
  await thread.getByRole("button", { name: "Edit" }).last().click();
  const edit = thread.getByRole("textbox", { name: "Save" });
  await edit.fill("At eight!");
  await edit.press("Enter");
  await expect(thread.getByText("At eight!")).toBeVisible();
  await thread.getByRole("button", { name: "Resolve" }).click();
  await expect(reply).toBeHidden();
  await thread.getByRole("button", { name: "Reopen" }).click();
  await expect(reply).toHaveValue("Unsent draft");
  await thread.getByRole("button", { name: "Delete message" }).last().click();
  await expect(thread.getByText("At eight!")).toHaveCount(0);
  await thread.getByRole("button", { name: "Delete thread" }).click();
  await expect(thread).toHaveCount(0);
});

type JournalWindow = Window & {
  __rivtoDemo: { editor: DocumentEditorAPI; reactEditor: DocumentEditorAPI };
};

test("edits multiple blocks in one stored note without editing the journal", async ({ page }) => {
  await page.goto("/?sideColumns=1");
  const note = page.getByRole("region", { name: "Side note" });
  const journal = page.locator("[data-side-layout-content]");
  const rows = note.locator(ROOT_BLOCK_SELECTOR);
  await expect(rows).toHaveCount(2);
  const last = note.getByRole("textbox").last();
  await last.click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Side only");
  await expect(rows).toHaveCount(3);
  await expect(last).toContainText("Side only");
  await expect(journal).not.toContainText("Side only");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(note).not.toContainText("Side only");
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(last).toContainText("Side only");

  const snapshot = await page.evaluate(() =>
    (window as unknown as JournalWindow).__rivtoDemo.editor.dump(),
  );
  const storage = snapshot.blocks.find((block) => block.type === "demo.side-storage")!;
  const stored = storage.children[0];
  const anchor = snapshot.blocks.find((block) => block.type === "demo.side-page")!.children[3];
  expect(stored.props.blockAnchorId).toBe(anchor.id);
  expect(stored.children.map((block) => block.content)).toEqual([
    "Bring binoculars",
    "Pack a notebook",
    "Side only",
  ]);
  await expect(rows.last()).toHaveAttribute(BLOCK_ID_ATTRIBUTE, stored.children[2].id);

  await page.reload();
  await expect(note).toBeVisible();
  await page.evaluate(
    (snapshot) => (window as unknown as JournalWindow).__rivtoDemo.editor.load(snapshot),
    snapshot,
  );
  await expect(rows.last()).toHaveAttribute(BLOCK_ID_ATTRIBUTE, stored.children[2].id);
  await expect(last).toContainText("Side only");
  await expect(journal).not.toContainText("Side only");
});

test("adds a second note to the same anchor and restores the first in place on undo", async ({
  page,
}) => {
  await page.goto("/");
  const notes = page.getByRole("region", { name: "Side note" });
  const journal = page.locator("[data-side-layout-content]");
  const handle = journal.getByRole("button", { name: /Open block: Take the long path/ });
  await handle.hover();
  await handle.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Add side note" }).click();
  await expect(notes).toHaveCount(2);
  const second = notes.last().getByRole("textbox").first();
  await second.click();
  await page.keyboard.type("Private checklist");
  await expect(second).toContainText("Private checklist");
  await notes.first().getByRole("button", { name: "Delete side note" }).click();
  await expect(notes).toHaveCount(1);
  await expect(second).toContainText("Private checklist");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(notes).toHaveCount(2);
  await expect(notes.first()).toContainText("Bring binoculars");
  await expect(second).toContainText("Private checklist");
  await page.getByRole("button", { name: "Edgeless", exact: true }).click();
  await expect(page.locator(".edgeless-viewport")).toBeVisible();
  await expect(page.getByText("Private checklist")).toHaveCount(0);
  await page.getByRole("button", { name: "Page", exact: true }).click();
  await expect(second).toContainText("Private checklist");
  await expect(journal).not.toContainText("Private checklist");
});

test("keeps a note attached by ID when its anchor moves, disappears and returns", async ({
  page,
}) => {
  await page.goto("/?sideColumns=1");
  const note = page.getByRole("region", { name: "Side note" });
  const first = note.locator(ROOT_BLOCK_SELECTOR).first();
  const id = await first.getAttribute(BLOCK_ID_ATTRIBUTE);
  await page.evaluate(() => {
    const { blocks } = (window as unknown as JournalWindow).__rivtoDemo.editor;
    const roots = blocks.getRootIds();
    blocks.moveBlock(roots[3], roots[1], "before");
  });
  await expect(first).toHaveAttribute(BLOCK_ID_ATTRIBUTE, id!);
  await page.evaluate(() => {
    const { blocks } = (window as unknown as JournalWindow).__rivtoDemo.editor;
    blocks.removeBlock(blocks.getRootIds()[1]);
  });
  await expect(note).toHaveCount(0);
  await page.evaluate(() => (window as unknown as JournalWindow).__rivtoDemo.editor.history.undo());
  await expect(first).toHaveAttribute(BLOCK_ID_ATTRIBUTE, id!);
});

test("keeps reminders aligned as a comment thread grows and shrinks", async ({ page }) => {
  await page.goto("/");
  const gap = 8;
  await page.addStyleTag({ content: `.page-surface { ${BLOCK_GAP_PROPERTY}:${gap}px; gap:18px }` });
  const rows = page.locator("[data-side-layout-content]").locator(BLOCK_ROW_SELECTOR);
  const walk = rows.filter({ hasText: "Take the long path" });
  const lake = rows.filter({ hasText: "The lake is usually quiet" });
  await walk.scrollIntoViewIfNeeded();
  const walkRow = (await walk.elementHandle())!;
  const thread = page.getByRole("region", { name: "Comment thread" });
  const sideNote = page.getByRole("region", { name: "Side note" });
  const reminders = page.getByRole("region", { name: "Reminders" });
  /**
   * Measures both positions in one frame because HTML widgets above can still
   * change height between two Playwright calls and move the entire section.
   *
   * @param target - Visible row or card in the same journal.
   * @returns Vertical distance between their top edges in CSS pixels.
   */
  async function offsetFromWalk(target: Locator) {
    return target.evaluate(
      (element, row) => element.getBoundingClientRect().top - row.getBoundingClientRect().top,
      walkRow,
    );
  }
  await expect.poll(() => offsetFromWalk(thread)).toBeCloseTo(0, 0);
  await expect.poll(() => offsetFromWalk(sideNote)).toBeCloseTo(0, 0);
  const comment = (await thread.boundingBox())!;
  const initialTop = comment.height + gap;
  await expect.poll(() => offsetFromWalk(lake)).toBeCloseTo(initialTop, 0);
  await expect.poll(() => offsetFromWalk(reminders)).toBeCloseTo(initialTop, 0);
  const reply = thread.getByRole("textbox", { name: "Reply to comment" });
  await reply.fill("Eight sounds good");
  await reply.press("Enter");
  await expect(thread.getByText("Eight sounds good")).toBeVisible();
  const growth = (await thread.boundingBox())!.height - comment.height;
  expect(growth).toBeGreaterThan(0);
  await expect.poll(() => offsetFromWalk(lake)).toBeCloseTo(initialTop + growth, 0);
  await expect.poll(() => offsetFromWalk(reminders)).toBeCloseTo(initialTop + growth, 0);
  await thread.getByRole("button", { name: "Delete thread" }).click();
  const noteBounds = (await sideNote.boundingBox())!;
  await expect.poll(() => offsetFromWalk(lake)).toBeLessThan(noteBounds.height);
  const topWithoutThread = await offsetFromWalk(lake);
  // Removing the thread moves the reminders and their paragraph back up together.
  await expect.poll(() => offsetFromWalk(reminders)).toBeCloseTo(topWithoutThread, 0);
  await sideNote.getByRole("button", { name: "Delete side note" }).click();
  await expect(sideNote).toHaveCount(0);
  expect(await offsetFromWalk(lake)).toBeCloseTo(topWithoutThread, 0);
  expect(topWithoutThread).toBeGreaterThan(0);
});

test("resolves the public block gap to the same length used between roots", async ({ page }) => {
  await page.goto("/?sideColumns=1");
  const journal = page.locator("[data-side-layout-content] > .page-surface");
  // Keep the host's public CSS spelling independent of the internal constant.
  await page.addStyleTag({ content: ".page-surface { --rivto-block-gap: calc(7px + 2px) }" });
  await expect(journal).toHaveCSS(BLOCK_GAP_PROPERTY, "9px");
  await expect(journal.locator("[data-virtual-block-id]").first()).toHaveCSS(
    "padding-bottom",
    "9px",
  );
});

test("follows the block gap independently of the editor row gap", async ({ page }) => {
  await page.goto("/?sideColumns=1");
  const anchor = page.getByRole("button", { name: /Open block: .*What to bring/ }).first();
  await anchor.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Add comment" }).click();
  const thread = page.getByRole("region", { name: "Comment thread" }).last();
  await expect(thread.getByRole("textbox", { name: "New comment" })).toBeVisible();
  const journal = page.locator("[data-side-layout-content] > .page-surface");
  const reminders = page.getByRole("region", { name: "Reminders" });
  const rem = await journal.evaluate((element) => {
    element.style.rowGap = "18px";
    return parseFloat(getComputedStyle(document.documentElement).fontSize);
  });
  for (const [gap, expected] of [
    ["0px", 0],
    ["0.5rem", rem / 2],
    ["calc(0.5rem + 1px)", rem / 2 + 1],
  ] as const) {
    await journal.evaluate(
      (element, { property, value }) => {
        element.style.setProperty(property, value);
      },
      { property: BLOCK_GAP_PROPERTY, value: gap },
    );
    await expect
      .poll(async () => {
        const stack = (await reminders.boundingBox())!;
        return (await thread.boundingBox())!.y - (stack.y + stack.height);
      })
      .toBeCloseTo(expected, 0);
  }
});

test("unfolds reminders below their anchor and moves the following block and thread", async ({
  page,
}) => {
  await page.goto("/?sideColumns=1");
  const anchor = page.getByRole("button", { name: /Open block: .*What to bring/ }).first();
  await anchor.hover();
  await anchor.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Add comment" }).click();
  const next = page.getByRole("region", { name: "Comment thread" }).last();
  await expect(next.getByRole("textbox", { name: "New comment" })).toBeVisible();
  const stack = page.getByRole("region", { name: "Reminders" });
  const toggle = stack.getByRole("button", { name: /Reminders/ });
  const cards = stack.locator("article");
  const start = (await stack.boundingBox())!;
  const front = (await cards.first().boundingBox())!;
  const back = (await cards.last().boundingBox())!;
  expect(back.y).toBeLessThan(front.y + front.height);
  expect(back.y + back.height).toBeGreaterThan(front.y + front.height);
  const row = (await anchor.boundingBox())!;
  const following = page.getByRole("button", { name: /Open block: Look for herons/ });
  const collapsedTop = (await following.boundingBox())!.y;
  await stack.hover();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(stack.getByRole("listitem")).toHaveCount(3);
  await expect.poll(async () => (await stack.boundingBox())!.width).toBeGreaterThan(start.width);
  await expect
    .poll(async () => {
      const positions = await cards.evaluateAll((elements) =>
        elements.map((el) => el.getBoundingClientRect()),
      );
      return (
        positions.every((rect, i) => !i || rect.top > positions[i - 1].bottom) &&
        (await next.boundingBox())!.y > positions[2].bottom
      );
    })
    .toBe(true);
  expect((await anchor.boundingBox())!.y).toBeCloseTo(row.y, 0);
  await expect.poll(async () => (await following.boundingBox())!.y).toBeGreaterThan(collapsedTop);
  await page.mouse.move(5, 5);
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect.poll(async () => (await stack.boundingBox())!.width).toBeCloseTo(start.width, 0);
  await expect.poll(async () => (await following.boundingBox())!.y).toBeCloseTo(collapsedTop, 0);
});

test("toggles reminders by keyboard and dismisses the last card on a narrow screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?sideColumns=1");
  const stack = page.getByRole("region", { name: "Reminders" });
  const toggle = stack.getByRole("button", { name: /Reminders/ });
  await toggle.press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Tab");
  await expect(stack.getByRole("button", { name: /Dismiss/ }).first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.press("Space");
  for (const count of [3, 2, 1]) {
    const dismiss = stack.getByRole("button", { name: /Dismiss/ });
    await expect(dismiss).toHaveCount(count);
    await dismiss.first().press("Enter");
  }
  await expect(stack).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("adds a reminder stack from the journal slash menu but excludes side note editors", async ({
  page,
}) => {
  await page.goto("/?sideColumns=1");
  const journal = page.locator("[data-side-layout-content]");
  const content = journal.getByRole("textbox", { name: "Markdown block content" }).first();
  await content.click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/reminders");
  await page.locator('[data-slash-command="demo.side.reminders"]').click();
  await expect(page.getByRole("region", { name: "Reminders" })).toHaveCount(2);
  const sideNote = page.getByRole("region", { name: "Side note" });
  const handle = sideNote.getByRole("button", { name: /Open block/ }).first();
  await handle.hover();
  await handle.click({ button: "right" });
  await expect(page.getByRole("menu")).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Add side note" })).toHaveCount(0);
});

test("keeps a distant block's card reachable above a narrow journal and preserves drafts on resize", async ({
  page,
}) => {
  await page.goto("/?sideColumns=1&repeat=2");
  const input = page.getByPlaceholder("Reply to comment…");
  await input.fill("Keep me");
  const original = await input.elementHandle();
  await page.setViewportSize({ width: 390, height: 844 });
  const journal = page.locator("[data-side-layout-content]");
  await expect(journal.locator('[data-virtualized="false"]')).toBeAttached();
  const last = journal.getByRole("button", { name: /Open block/ }).last();
  await last.scrollIntoViewIfNeeded();
  await last.hover();
  await last.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Add comment" }).click();
  const comment = page.getByRole("textbox", { name: "New comment" });
  await comment.click();
  await page.keyboard.type("Last paragraph");
  await expect(comment).toHaveValue("Last paragraph");
  await expect(comment).toBeInViewport();
  await expect(input).toHaveValue("Keep me");
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(journal.locator('[data-virtualized="true"]')).toBeAttached();
  await expect(input).toHaveValue("Keep me");
  expect(await input.evaluate((node, previous) => node === previous, original)).toBe(true);
});

test("shows margin cards in today's journal and keeps them across Edgeless", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  const today = page.locator('[data-journal-document="today"]');
  const sideNote = today.getByRole("region", { name: "Side note" });
  const reply = today.getByPlaceholder("Reply to comment…");
  const reminders = today.getByRole("region", { name: "Reminders" });
  await today
    .locator(BLOCK_ROW_SELECTOR)
    .filter({ hasText: "Take the long path" })
    .scrollIntoViewIfNeeded();
  await expect(sideNote).toBeInViewport();
  await expect(reply).toBeInViewport();
  await expect(reminders).toBeInViewport();
  await expect(today.locator("[data-side-layout-content] > .page-surface")).toHaveCSS(
    "width",
    "720px",
  );
  await expect(page.locator('[data-journal-document="yesterday"] [data-side-layout]')).toHaveCount(
    0,
  );
  await reply.fill("Eight sounds good");
  await reply.press("Enter");
  await reply.fill("Unsent text");
  await reminders.hover();
  await reminders
    .getByRole("button", { name: /Dismiss/ })
    .first()
    .click();
  await sideNote.getByRole("button", { name: "Delete side note" }).click();
  await today.getByRole("button", { name: "Edgeless", exact: true }).click();
  await expect(today.locator(".edgeless-viewport")).toBeVisible();
  await expect(today.locator("[data-side-layout]")).toHaveCount(0);
  await today.getByRole("button", { name: "Page", exact: true }).click();
  await expect(reply).toHaveValue("Unsent text");
  await expect(today.getByText("Eight sounds good")).toBeVisible();
  await expect(reminders.locator("article")).toHaveCount(2);
  await expect(sideNote).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(reply).toHaveValue("Unsent text");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("keeps arrow navigation inside a side note at its last block", async ({ page }) => {
  await page.goto("/");
  const yesterday = page.locator('[data-journal-document="yesterday"]');
  await yesterday.getByRole("button", { name: "Add block", exact: true }).click();
  const last = page.getByRole("region", { name: "Side note" }).getByRole("textbox").last();
  await last.click();
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowDown");
  await expect(last).toBeFocused();

  // The note sits between journal pages in DOM order. ArrowUp must skip it.
  const firstYesterday = yesterday.locator("[data-block-content]").first();
  await firstYesterday.click();
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowUp");
  await expect(page.locator("[data-side-layout-content] [data-block-content]:focus")).toHaveCount(
    1,
  );
});

test("pastes separate paragraphs into a new side note without adding journal rows", async ({
  page,
}) => {
  await page.goto("/?sideColumns=1");
  const journal = page.locator("[data-side-layout-content]");
  const content = journal.getByRole("textbox").first();
  await content.click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/note");
  await page.locator('[data-slash-command="demo.side.note"]').click();
  const notes = page.getByRole("region", { name: "Side note" });
  await expect(notes).toHaveCount(2);
  const added = notes.filter({ hasNotText: "Bring binoculars" });
  const input = added.getByRole("textbox").first();
  await input.click();
  await input.evaluate((element) => {
    const data = new DataTransfer();
    data.setData("text/plain", "First entry\nSecond entry");
    const event = new ClipboardEvent("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: data });
    element.dispatchEvent(event);
  });
  await expect(added.locator(ROOT_BLOCK_SELECTOR)).toHaveCount(2);
  await expect(added.getByRole("textbox")).toHaveText(["First entry", "Second entry"]);
  await expect(journal).not.toContainText("First entry");
  await expect(journal).not.toContainText("Second entry");
});

test("restores a report of visible rows into the journal without exposing either root", async ({
  page,
}) => {
  await page.goto("/");
  const journal = page.locator("[data-side-layout-content]");
  const input = page.getByLabel("Restore Review report");
  const snapshot = await input.evaluate(() => {
    const { editor } = (window as unknown as JournalWindow).__rivtoDemo;
    const first = editor.blocks.getBlock(editor.blocks.getRootIds()[0])!;
    return {
      version: 9,
      blocks: [{ ...first, content: "Restored row" }],
      elements: [],
      rootElementIds: [],
    };
  });
  await input.setInputFiles({
    name: "rows.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ snapshot })),
  });
  await expect(journal.locator(ROOT_BLOCK_SELECTOR)).toHaveCount(1);
  await expect(journal).toContainText("Restored row");
  await expect(page.getByRole("region", { name: "Side note" })).toHaveCount(0);
  const handle = journal.getByRole("button", { name: /Open block/ });
  await handle.hover();
  await handle.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Add side note" }).click();
  await expect(page.getByRole("region", { name: "Side note" })).toHaveCount(1);
});

test("paints a journal drop between the note's blocks and undoes the move", async ({ page }) => {
  // The standalone journal has the same two editor roots without resizing HTML
  // widgets moving the four-pixel gap while the pointer is held over it.
  await page.goto("/?sideColumns=1");
  const side = page.getByRole("region", { name: "Side note" });
  const rows = side.locator(BLOCK_ROW_SELECTOR);
  const source = page
    .locator("[data-side-layout-content]")
    .locator(ROOT_BLOCK_SELECTOR)
    .filter({ hasText: "A few plans for slowing down" });
  await rows.first().scrollIntoViewIfNeeded();
  const original = await source.getByRole("textbox").textContent();
  await source.hover();
  const handle = source.getByRole("button", { name: /Open block/ });
  await handle.hover();
  await page.mouse.down();
  const from = (await handle.boundingBox())!;
  await page.mouse.move(from.x - 30, from.y + from.height / 2, { steps: 4 });
  await expect(page.locator(".rivto-block-drag-preview")).toBeVisible();
  const [first, second] = await rows.evaluateAll((elements) =>
    elements.map((row) => row.getBoundingClientRect()),
  );
  const gap = (first.bottom + second.top) / 2;
  await page.mouse.move(first.left + 15, gap);
  const line = page.locator(".rivto-block-drop-line:visible");
  await expect(side.locator('[data-block-drop-active="between"]')).toHaveCount(1);
  await expect(line).toHaveCount(1);
  const bounds = (await line.boundingBox())!;
  expect(bounds.y + bounds.height / 2).toBeCloseTo(gap, 0);
  await expectPaintedBoundary(page);
  await expect(side.locator(".rivto-block-drop-line")).toHaveCount(1);
  await page.mouse.up();
  await expect(line).toHaveCount(0);
  await expect(source).toHaveCount(0);
  await expect(side.getByRole("textbox")).toHaveText([
    "Bring binoculars",
    original!,
    "Pack a notebook",
  ]);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(source).toHaveCount(1);
  await expect(side.getByRole("textbox")).toHaveText(["Bring binoculars", "Pack a notebook"]);
});

test("shows one add control only in an empty note and retains the journal controls", async ({
  page,
}) => {
  await page.goto("/?sideColumns=1");
  const side = page.getByRole("region", { name: "Side note" });
  const buttons = side.getByRole("button", { name: /^Add (\d+ )?blocks?$/ });
  await expect(side.getByRole("textbox")).toHaveCount(2);
  const sideEditor = side.getByRole("region", { name: "Block editor" });
  await expect(sideEditor).toHaveCount(1);
  await expect(sideEditor).toHaveAttribute("data-rivto-page-editor-root", "true");
  await expect(sideEditor.locator(":scope > [data-page-end-slot]")).toBeAttached();
  await expect(
    page.locator("[data-side-layout-content] > [data-rivto-page-editor-root]"),
  ).toHaveCount(1);
  await expect(buttons).toHaveCount(0);
  await expect(
    page
      .locator("[data-side-layout-content]")
      .getByRole("button", { name: "Add block", exact: true }),
  ).toHaveCount(1);
  await page.evaluate(() => {
    const { blocks } = (window as unknown as JournalWindow).__rivtoDemo.reactEditor;
    const [note] = blocks.getChildIds("demo.side-storage");
    blocks.removeBlocks(blocks.getChildIds(note));
  });
  await expect(buttons).toHaveCount(1);
  await buttons.click();
  await expect(side.getByRole("textbox")).toBeFocused();
  await page.keyboard.type("New entry");
  await expect(side.getByRole("textbox")).toHaveText("New entry");
  await expect(buttons).toHaveCount(0);
});

test("centers a wide forecast between journal blocks and fits it on phones", async ({ page }) => {
  await page.goto("/?sideColumns=1");
  const layout = page.locator("[data-side-layout]");
  const forecast = page.getByRole("region", { name: "Hourly forecast" });
  const rain = layout.locator(BLOCK_ROW_SELECTOR).filter({ hasText: "If it rains" });
  const lunch = layout.locator(BLOCK_ROW_SELECTOR).filter({ hasText: "Lunch on the grass" });
  for (const [width, ratio] of [
    [1440, 1.5],
    [390, 1],
  ]) {
    await page.setViewportSize({ width, height: 900 });
    await forecast.scrollIntoViewIfNeeded();
    await expect(async () => {
      const editor = (await layout.boundingBox())!;
      const card = (await forecast.boundingBox())!;
      const anchor = (await rain.boundingBox())!;
      expect(card.width).toBeCloseTo(editor.width * ratio, 0);
      expect(card.x + card.width / 2).toBeCloseTo(editor.x + editor.width / 2, 0);
      expect(card.y).toBeGreaterThanOrEqual(anchor.y + anchor.height - 1);
      expect(card.y + card.height).toBeLessThanOrEqual((await lunch.boundingBox())!.y + 1);
    }).toPass({ timeout: 5000 });
  }
});
