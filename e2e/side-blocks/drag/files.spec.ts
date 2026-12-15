/** Native PNG previews, committed destinations and undo in empty and populated notes. */
import { expect, test, type Locator, type Page } from "@playwright/test";

/** Viewport point used for both file feedback and release. */
interface DropPoint {
  readonly x: number;
  readonly y: number;
}

/** Persisted identities for the first ordinary row in the left side note. */
interface SideRowState {
  readonly rootId: string;
  readonly targetId: string;
  readonly childIds: readonly string[];
  readonly targetChildIds: readonly string[];
}

/**
 * Reads the left note's actual container and first displayed block IDs.
 *
 * @param page - Demo page containing the prepared side-block document.
 * @returns Current note root, target row, and canonical child order.
 */
async function readLeftSideRow(page: Page): Promise<SideRowState> {
  return page.evaluate(() => {
    const side = document.querySelector<HTMLElement>(
      '[data-journal-document="today"] [data-side-block-placement="left"]',
    )!;
    const editor = window.__rivtoDemo.editor;
    const record = editor
      .getDocument()
      .pluginData.getField<{ data: { rootBlockId: string } }>("editor_sides", [
        "nodes",
        side.dataset.sideBlockId!,
      ])!;
    const childIds = editor.blocks.getChildIds(record.data.rootBlockId);
    return {
      rootId: record.data.rootBlockId,
      targetId: childIds[0]!,
      childIds,
      targetChildIds: editor.blocks.getChildIds(childIds[0]!),
    };
  });
}

/**
 * Dispatches one valid PNG through the surface dragover or drop path.
 *
 * A fresh transfer matches separate native events while coordinates remain exact.
 *
 * @param page - Browser page owning the receiving side panel.
 * @param point - Viewport point shared by preview and release.
 * @param type - Native file event to dispatch.
 * @returns Resolves after the event reaches the topmost element at the point.
 * @throws If no element receives pointer input at the requested coordinates.
 */
async function dispatchFileDrag(
  page: Page,
  point: DropPoint,
  type: "dragover" | "drop",
): Promise<void> {
  await page.evaluate(
    ({ x, y, eventType }) => {
      const target = document.elementFromPoint(x, y);
      if (!target) {
        throw new Error("Side row has no native file-drop target");
      }
      const bytes = Uint8Array.from(
        atob(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
        ),
        (character) => character.charCodeAt(0),
      );
      const data = new DataTransfer();
      data.items.add(new File([bytes], "side-drop.png", { type: "image/png" }));
      const event = new DragEvent(eventType, {
        bubbles: true,
        cancelable: true,
        clientX: x,
        clientY: y,
      });
      Object.defineProperty(event, "dataTransfer", { value: data });
      target.dispatchEvent(event);
    },
    { ...point, eventType: type },
  );
}

/**
 * Clears file feedback without committing the currently previewed destination.
 *
 * @param page - Browser page with active file-drag feedback.
 * @returns Resolves after the shared dragend cleanup runs.
 */
async function cancelFileDrag(page: Page): Promise<void> {
  await page.evaluate(() => document.dispatchEvent(new DragEvent("dragend", { bubbles: true })));
}

/**
 * Previews a lower file boundary and measures its painted start from editable text.
 *
 * @param page - Browser page receiving the native file preview.
 * @param block - Ordinary writing block whose lower boundary is targeted.
 * @param edge - Horizontal block edge selecting the intended hierarchy depth.
 * @returns Painted line start relative to this block's actual editable text start.
 */
async function previewLineFromText(
  page: Page,
  block: Locator,
  edge: "start" | "end",
): Promise<number> {
  await block.scrollIntoViewIfNeeded();
  const geometry = await block.evaluate((element, horizontalEdge) => {
    const bounds = element.getBoundingClientRect();
    const text = element.querySelector<HTMLElement>(
      ":scope > .rivto-block-row [data-block-content]",
    )!;
    return {
      point: {
        x: horizontalEdge === "start" ? bounds.left + 2 : bounds.right - 2,
        y: bounds.bottom - 2,
      },
      textStart: text.getBoundingClientRect().left,
    };
  }, edge);
  await dispatchFileDrag(page, geometry.point, "dragover");
  const line = page.locator(".rivto-block-drop-line:visible");
  await expect(line).toHaveCount(1);
  const lineStart = (await line.boundingBox())!.x;
  await cancelFileDrag(page);
  return lineStart - geometry.textStart;
}

/**
 * Locates the first rendered root in the main Page surface.
 *
 * @param page - Browser page containing today's journal document.
 * @returns Stable main-Page root locator excluding nested side panels.
 */
function mainPageRoot(page: Page): Locator {
  return page
    .locator('[data-journal-document="today"] .page-surface')
    .first()
    .locator("[data-virtual-block-id] > .rivto-block")
    .first();
}

/**
 * Verifies one root-level image insertion and restores the original order.
 *
 * @param page - Browser page containing the committed PNG.
 * @param state - Original note root, target, and child order.
 * @returns Resolves after one undo restores the exact note-local model and rendering.
 */
async function expectRootImageAndUndo(page: Page, state: SideRowState): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(({ rootId, targetId }) => {
        const blocks = window.__rivtoDemo.editor.blocks;
        const childIds = blocks.getChildIds(rootId);
        const imageId = childIds.find((id) => blocks.getBlockNode(id)?.type === "image");
        return {
          types: childIds.map((id) => blocks.getBlockNode(id)?.type),
          imageParent: imageId ? blocks.getParentId(imageId) : undefined,
          targetIndex: childIds.indexOf(targetId),
          imageIndex: imageId ? childIds.indexOf(imageId) : -1,
        };
      }, state),
    )
    .toEqual({
      types: ["paragraph", "image"],
      imageParent: state.rootId,
      targetIndex: 0,
      imageIndex: 1,
    });
  await expect(
    page.locator(
      `[data-journal-document="today"] [data-side-block-placement="left"] [data-block-type="image"] .rivto-image`,
    ),
  ).toBeVisible();
  await expect(
    page.locator('[data-journal-document="today"] .page-surface [data-block-type="image"]'),
  ).toHaveCount(0);
  await page.evaluate(() => window.__rivtoDemo.editor.history.undo());
  await expect
    .poll(() =>
      page.evaluate((id) => window.__rivtoDemo.editor.blocks.getChildIds(id), state.rootId),
    )
    .toEqual(state.childIds);
}

test("drops a file after a side root at its outer edge and undoes the sibling", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  await expect(
    page.locator('[data-journal-document="today"] [data-side-block-placement="left"]'),
  ).toBeVisible();
  const state = await readLeftSideRow(page);
  const target = page.locator(
    `[data-journal-document="today"] [data-side-block-placement="left"] [data-block-id="${state.targetId}"]`,
  );
  const pageTarget = mainPageRoot(page);
  const pageLineFromText = await previewLineFromText(page, pageTarget, "start");
  const targetBounds = (await target.boundingBox())!;
  const point = {
    x: targetBounds.x + 2,
    y: targetBounds.y + targetBounds.height - 1,
  };

  await dispatchFileDrag(page, point, "dragover");
  const line = page.locator(".rivto-block-drop-line:visible");
  await expect(line).toHaveCount(1);
  const lineBounds = (await line.boundingBox())!;
  const targetTextBounds = (await target
    .locator(":scope > .rivto-block-row [data-block-content]")
    .boundingBox())!;
  expect(lineBounds.x - targetTextBounds.x).toBeCloseTo(pageLineFromText, 0);
  expect(lineBounds.y + lineBounds.height / 2).toBeCloseTo(targetBounds.y + targetBounds.height, 0);

  await dispatchFileDrag(page, point, "drop");
  await expectRootImageAndUndo(page, state);
  await expect(
    page.locator('[data-journal-document="today"] [data-block-type="image"]'),
  ).toHaveCount(0);
});

/**
 * Narrows an empty note and checks that its add control has equal insets on all sides.
 *
 * @param side - Empty note whose width is set to 120 CSS pixels.
 * @param add - Add control used as the native drop target.
 * @returns Resolves to the center of the control in viewport coordinates.
 * @throws If the control is inaccessible or its insets differ.
 */
async function measureEmptyNoteTarget(side: Locator, add: Locator): Promise<DropPoint> {
  await side.evaluate((element) => element.style.setProperty("width", "120px"));
  // Wait for the narrower note to settle around its anchor before measuring the drop target.
  await add.click({ trial: true });
  const bounds = (await add.boundingBox())!;
  const note = (await side.boundingBox())!;
  const leftInset = bounds.x - note.x;
  expect(leftInset).toBeGreaterThan(0);
  expect(note.x + note.width - bounds.x - bounds.width).toBeCloseTo(leftInset, 0);
  expect(bounds.y - note.y).toBeCloseTo(leftInset, 0);
  expect(note.y + note.height - bounds.y - bounds.height).toBeCloseTo(leftInset, 0);
  return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
}

test("drops a PNG into an empty side note and restores its add control on undo", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  await expect(side).toBeVisible();
  const { rootId, targetId } = await readLeftSideRow(page);
  await page.evaluate((id) => {
    window.__rivtoDemo.editor.blocks.removeBlock(id);
    window.__rivtoDemo.editor.history.clear();
  }, targetId);
  const surface = side.locator("[data-rivto-block-editor]");
  const add = surface.getByRole("button", { name: /add (?:a )?block/i });
  await expect(add).toHaveCSS("border-top-style", "dashed");
  await expect(add).toHaveAccessibleName("Press to add a block or drop a block or file here");
  const point = await measureEmptyNoteTarget(side, add);
  await dispatchFileDrag(page, point, "dragover");
  await expect(surface).toHaveAttribute("data-block-drop-active", "true");
  await expect(add).toHaveCSS("border-top-style", "solid");
  await dispatchFileDrag(page, point, "drop");
  await expect(side.locator("[data-block-type=image] .rivto-image")).toBeVisible();
  /**
   * Reads the note contents after each file, keyboard or undo operation.
   *
   * @returns Resolves to direct child types in stored order, with undefined for a missing node.
   */
  const readChildTypes = () =>
    page.evaluate((id) => {
      const { blocks } = window.__rivtoDemo.editor;
      return blocks.getChildIds(id).map((child) => blocks.getBlockNode(child)?.type);
    }, rootId);
  await expect.poll(readChildTypes).toEqual(["image"]);
  await page.evaluate(() => window.__rivtoDemo.editor.history.undo());
  await expect.poll(readChildTypes).toEqual([]);
  await expect(add).toHaveCSS("border-top-style", "dashed");
  await add.focus();
  await page.keyboard.press("Enter");
  await expect.poll(readChildTypes).toEqual(["paragraph"]);
  await expect(side.locator('[data-block-type="paragraph"] [data-block-content]')).toBeFocused();
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(readChildTypes).toEqual([]);
  await expect(add).toBeVisible();
});

/**
 * Verifies one ordinary child insertion and restores both affected child lists.
 *
 * @param page - Browser page containing the committed PNG.
 * @param state - Original note and target child orders.
 * @param target - Receiving ordinary block whose subtree renders the image.
 * @returns Resolves after one undo restores the exact note-local model.
 */
async function expectChildImageAndUndo(
  page: Page,
  state: SideRowState,
  target: Locator,
): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(({ rootId, targetId }) => {
        const blocks = window.__rivtoDemo.editor.blocks;
        const targetChildren = blocks.getChildIds(targetId);
        const imageId = targetChildren.find((id) => blocks.getBlockNode(id)?.type === "image");
        return {
          rootChildren: blocks.getChildIds(rootId),
          targetChildren,
          imageParent: imageId ? blocks.getParentId(imageId) : undefined,
        };
      }, state),
    )
    .toEqual({
      rootChildren: state.childIds,
      targetChildren: [expect.any(String)],
      imageParent: state.targetId,
    });
  await expect(target.locator('[data-block-type="image"] .rivto-image')).toBeVisible();
  await page.evaluate(() => window.__rivtoDemo.editor.history.undo());
  await expect
    .poll(() =>
      page.evaluate(
        ({ rootId, targetId }) => ({
          rootChildren: window.__rivtoDemo.editor.blocks.getChildIds(rootId),
          targetChildren: window.__rivtoDemo.editor.blocks.getChildIds(targetId),
        }),
        state,
      ),
    )
    .toEqual({ rootChildren: state.childIds, targetChildren: state.targetChildIds });
}

test("drops a file inside ordinary side content and undoes the child", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  await expect(side).toBeVisible();
  const state = await readLeftSideRow(page);
  const target = side.locator(`[data-block-id="${state.targetId}"]`);
  await expect(target).toBeVisible();
  const pageTarget = mainPageRoot(page);
  const pageLineFromText = await previewLineFromText(page, pageTarget, "end");
  const sideLineFromText = await previewLineFromText(page, target, "end");
  expect(sideLineFromText).toBeCloseTo(pageLineFromText, 0);
  const content = (await target
    .locator(":scope > .rivto-block-row .rivto-block-content")
    .boundingBox())!;
  const point = { x: content.x + content.width / 2, y: content.y + content.height / 2 };

  await dispatchFileDrag(page, point, "dragover");
  await expect(target).toHaveAttribute("data-block-drop-active", "true");
  await expect(page.locator(".rivto-block-drop-line:visible")).toHaveCount(0);

  await dispatchFileDrag(page, point, "drop");
  await expectChildImageAndUndo(page, state, target);
  await expect(
    page.locator('[data-journal-document="today"] [data-block-type="image"]'),
  ).toHaveCount(0);
});

/** Seeded nested ordinary row and explicit container lane identities. */
interface SideTargetIds {
  readonly rootId: string;
  readonly rootChildIds: readonly string[];
  readonly nestedParentId: string;
  readonly nestedId: string;
  readonly laneId: string;
}

/**
 * Adds one nested Page row through the active public panel for geometry comparison.
 *
 * @param page - Browser page owning the main Page panel.
 * @param main - Main Page surface that becomes the active panel.
 * @returns Locator for the inserted child writing block.
 */
async function createPageNestedReference(page: Page, main: Locator): Promise<Locator> {
  await main.focus();
  const childId = await page.evaluate(() => {
    const panel = window.__rivtoDemo.reactEditor.panels.getActive();
    if (!panel) {
      throw new Error("The main Page panel did not activate");
    }
    const parent = panel.blocks.insertBlock({
      type: "paragraph",
      content: "Page geometry parent",
      children: [{ type: "paragraph", content: "Page geometry child" }],
    });
    return window.__rivtoDemo.editor.blocks.getChildIds(parent.id)[0]!;
  });
  return main.locator(`[data-block-id="${childId}"]`);
}

/**
 * Adds one nested ordinary target and one explicit container to the left note.
 *
 * @param side - Mounted left side note that owns the test-local subtree.
 * @returns Persisted IDs and the complete root order after fixture insertion.
 */
async function createSideTargets(side: Locator): Promise<SideTargetIds> {
  return side.evaluate((element) => {
    const editor = window.__rivtoDemo.editor;
    const factory = window.__rivtoDemo.reactEditor.defaultWritingBlockFactory;
    const record = editor
      .getDocument()
      .pluginData.getField<{ data: { rootBlockId: string } }>("editor_sides", [
        "nodes",
        (element as HTMLElement).dataset.sideBlockId!,
      ])!;
    const nestedParentId = editor.blocks.insertBlock(
      { ...factory.createEmptyBlock(), content: "Nested parent" },
      { parentId: record.data.rootBlockId },
    ).id;
    const nestedId = editor.blocks.insertBlock(
      { ...factory.createEmptyBlock(), content: "Nested target" },
      { parentId: nestedParentId },
    ).id;
    const boardId = editor.blocks.insertBlock(
      {
        type: "kanban",
        content: "Explicit board",
        children: [{ type: "kanban-column", content: "Explicit lane" }],
      },
      { parentId: record.data.rootBlockId },
    ).id;
    return {
      rootId: record.data.rootBlockId,
      rootChildIds: editor.blocks.getChildIds(record.data.rootBlockId),
      nestedParentId,
      nestedId,
      laneId: editor.blocks.getChildIds(boardId)[0]!,
    };
  });
}

/**
 * Verifies the nested PNG destination and restores it with one undo.
 *
 * @param page - Browser page containing the committed PNG.
 * @param ids - Test-local note, parent, nested row, and root order.
 * @param nested - Receiving nested row whose subtree renders the image.
 * @returns Resolves after one undo removes only the inserted nested child.
 */
async function expectNestedImageAndUndo(
  page: Page,
  ids: SideTargetIds,
  nested: Locator,
): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(({ rootId, nestedParentId, nestedId }) => {
        const blocks = window.__rivtoDemo.editor.blocks;
        const nestedChildren = blocks.getChildIds(nestedId);
        const imageId = nestedChildren.find((id) => blocks.getBlockNode(id)?.type === "image");
        return {
          rootChildren: blocks.getChildIds(rootId),
          parentChildren: blocks.getChildIds(nestedParentId),
          nestedChildren,
          imageParent: imageId ? blocks.getParentId(imageId) : undefined,
        };
      }, ids),
    )
    .toEqual({
      rootChildren: ids.rootChildIds,
      parentChildren: [ids.nestedId],
      nestedChildren: [expect.any(String)],
      imageParent: ids.nestedId,
    });
  await expect(nested.locator('[data-block-type="image"] .rivto-image')).toBeVisible();
  await page.evaluate(() => window.__rivtoDemo.editor.history.undo());
  await expect
    .poll(() =>
      page.evaluate((id) => window.__rivtoDemo.editor.blocks.getChildIds(id), ids.nestedId),
    )
    .toEqual([]);
}

/**
 * Checks that an explicit lane body keeps outline feedback without committing.
 *
 * @param page - Browser page used for native file feedback.
 * @param side - Side note containing the explicit lane.
 * @param laneId - Canonical receiving lane ID.
 * @returns Resolves after the preview is checked and cleared.
 */
async function expectExplicitLaneBody(page: Page, side: Locator, laneId: string): Promise<void> {
  const lane = side.locator(`[data-block-id="${laneId}"]`);
  await expect(lane).toBeVisible();
  const laneTarget = await lane
    .locator(":scope > .rivto-kanban-lane-header")
    .evaluate((element, id) => {
      const panel = window.__rivtoDemo.reactEditor.panels.getActive()!;
      const bounds = element.getBoundingClientRect();
      const point = { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 };
      const hit = document.elementFromPoint(point.x, point.y) ?? undefined;
      const target = panel.page.dropTargets.resolve(point.x, point.y, undefined, hit);
      return { point, destination: target?.destination, indicator: target?.indicator, id };
    }, laneId);
  expect(laneTarget.destination).toEqual({ kind: "inside", parentId: laneTarget.id });
  expect(laneTarget.indicator).toBeUndefined();
  await dispatchFileDrag(page, laneTarget.point, "dragover");
  await expect(lane).toHaveAttribute("data-block-drop-active", "true");
  await expect(page.locator(".rivto-block-drop-line:visible")).toHaveCount(0);
  await cancelFileDrag(page);
}

test("drops at an indented side boundary and preserves an explicit lane body", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const side = page.locator('[data-journal-document="today"] [data-side-block-placement="left"]');
  await expect(side).toBeVisible();
  const main = page.locator('[data-journal-document="today"] .page-surface').first();
  const pageNested = await createPageNestedReference(page, main);
  const ids = await createSideTargets(side);
  const nested = side.locator(`[data-block-id="${ids.nestedId}"]`);
  await expect(nested).toBeVisible();
  await nested.getByRole("textbox", { name: "Markdown block content" }).click();
  const pageLineFromText = await previewLineFromText(page, pageNested, "end");
  const sideLineFromText = await previewLineFromText(page, nested, "end");
  expect(sideLineFromText).toBeCloseTo(pageLineFromText, 0);
  const nestedTarget = await nested.evaluate((element, targetIds) => {
    const panel = window.__rivtoDemo.reactEditor.panels.getActive()!;
    const bounds = element.getBoundingClientRect();
    const point = { x: bounds.right - 2, y: bounds.bottom - 2 };
    const hit = document.elementFromPoint(point.x, point.y) ?? undefined;
    const target = panel.page.dropTargets.resolve(point.x, point.y, undefined, hit);
    return {
      point,
      destination: target?.destination,
      indicator: target?.indicator,
      expected: { kind: "inside", parentId: targetIds.nestedId },
    };
  }, ids);
  expect(nestedTarget.destination).toEqual(nestedTarget.expected);
  expect(nestedTarget.indicator).toBeDefined();
  await dispatchFileDrag(page, nestedTarget.point, "dragover");
  const line = page.locator(".rivto-block-drop-line:visible");
  await expect(line).toHaveCount(1);
  await expect(page.locator('[data-block-drop-active="true"]')).toHaveCount(0);
  const lineBounds = (await line.boundingBox())!;
  const nestedBounds = (await nested.boundingBox())!;
  const indicator = nestedTarget.indicator!;
  expect(lineBounds.x).toBeGreaterThan(nestedBounds.x);
  expect(lineBounds.x).toBeCloseTo(indicator.left, 0);
  expect(lineBounds.y).toBeCloseTo(indicator.top, 0);
  expect(lineBounds.width).toBeCloseTo(indicator.width, 0);
  expect(lineBounds.height).toBe(indicator.height);
  await dispatchFileDrag(page, nestedTarget.point, "drop");
  await expectNestedImageAndUndo(page, ids, nested);
  await expectExplicitLaneBody(page, side, ids.laneId);
});
