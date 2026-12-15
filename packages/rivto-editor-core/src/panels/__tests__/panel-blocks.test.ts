import { createTestEditor } from "../../editor/test-utils";
import { ChildrenPanel } from "../children-panel";
import { EmbeddingPanel } from "../embedding-panel";

/**
 * Measures panel-membership reads caused by unrelated, local, and payload edits.
 *
 * @param childCount - Number of observed descendants mounted in the scoped panel.
 * @returns Document membership-read counts and panel notifications for each edit.
 */
async function measurePanelMutations(childCount: number) {
  const editor = await createTestEditor();
  const children = Array.from({ length: childCount }, (_, index) => ({
    id: `page-${index}`,
    type: "paragraph",
  }));
  editor.blocks.insertBlock({ id: "page", type: "paragraph", children });
  editor.blocks.insertBlock({ id: "storage", type: "paragraph" });
  const panel = new ChildrenPanel(editor, { rootBlockId: "page" });
  const changed = jest.fn();
  children.forEach(({ id }) => panel.blocks.subscribeBlockNode(id, changed));
  const blocks = editor.getDocument().blocks;
  const hasBlock = jest.spyOn(blocks, "hasBlock");
  const getParentId = jest.spyOn(blocks, "getParentId");
  /**
   * Captures just the work since the preceding mutation and resets all three counters.
   *
   * @returns Membership checks, parent lookups and observer calls for one scenario.
   */
  function readAndResetCounts() {
    const counts = {
      hasBlock: hasBlock.mock.calls.length,
      getParentId: getParentId.mock.calls.length,
      notifications: changed.mock.calls.length,
    };
    hasBlock.mockClear();
    getParentId.mockClear();
    changed.mockClear();
    return counts;
  }
  try {
    editor.blocks.insertBlock({ id: "stored-item", type: "paragraph" }, { parentId: "storage" });
    const storage = readAndResetCounts();
    editor.blocks.insertBlock({ id: "new-page-item", type: "paragraph" }, { parentId: "page" });
    editor.history.undo();
    const insert = readAndResetCounts();
    editor.blocks.moveBlocks(["page-0"], "page-1", "after");
    editor.history.undo();
    const move = readAndResetCounts();
    editor.blocks.updateBlock("page-0", { content: "updated" });
    return { insert, move, storage, text: readAndResetCounts() };
  } finally {
    hasBlock.mockRestore();
    getParentId.mockRestore();
    await panel.destroy();
    await editor.destroy();
  }
}

it("keeps sibling, local structure, and text work independent of mounted descendants", async () => {
  const small = await measurePanelMutations(2);
  const large = await measurePanelMutations(200);

  expect(small.storage.notifications).toBe(0);
  expect(large.storage.notifications).toBe(0);
  expect(large.storage).toEqual(small.storage);
  expect(large.storage.hasBlock + large.storage.getParentId).toBeLessThanOrEqual(2);
  expect(small.insert.notifications).toBe(0);
  expect(large.insert.notifications).toBe(0);
  expect(large.insert).toEqual(small.insert);
  expect(large.insert.hasBlock + large.insert.getParentId).toBeLessThanOrEqual(4);
  expect(small.move.notifications).toBe(0);
  expect(large.move.notifications).toBe(0);
  expect(large.move).toEqual(small.move);
  expect(large.move.hasBlock + large.move.getParentId).toBeLessThanOrEqual(10);
  expect(small.text.notifications).toBe(1);
  expect(large.text.notifications).toBe(1);
  expect(large.text).toEqual(small.text);
  expect(large.text.hasBlock + large.text.getParentId).toBeLessThanOrEqual(3);
});

it("removes shared hierarchy tracking with the last keyed observer", async () => {
  const editor = await createTestEditor();
  editor.blocks.insertBlock({
    id: "page",
    type: "paragraph",
    children: [{ id: "child", type: "paragraph" }],
  });
  editor.blocks.insertBlock({ id: "storage", type: "paragraph" });
  const panel = new ChildrenPanel(editor, { rootBlockId: "page" });
  const stop = panel.blocks.subscribeBlockNode("child", jest.fn());
  stop();
  const hasBlock = jest.spyOn(editor.getDocument().blocks, "hasBlock");
  try {
    editor.blocks.insertBlock({ id: "stored-item", type: "paragraph" }, { parentId: "storage" });
    expect(hasBlock).not.toHaveBeenCalled();
  } finally {
    hasBlock.mockRestore();
    await panel.destroy();
    await editor.destroy();
  }
});

it("does not notify or reattach an observer disposed by an earlier listener", async () => {
  const editor = await createTestEditor();
  editor.blocks.insertBlock({
    id: "page",
    type: "paragraph",
    children: [
      {
        id: "group",
        type: "paragraph",
        children: [
          { id: "first", type: "paragraph" },
          { id: "second", type: "paragraph" },
        ],
      },
    ],
  });
  editor.blocks.insertBlock({ id: "outside", type: "paragraph" });
  const panel = new ChildrenPanel(editor, { rootBlockId: "page" });
  let stopSecond = () => {};
  const second = jest.fn();
  const first = jest.fn(() => stopSecond());
  const stopFirst = panel.blocks.subscribeBlockNode("first", first);
  stopSecond = panel.blocks.subscribeBlockNode("second", second);
  try {
    editor.blocks.moveBlocks(["group"], "outside", "inside");
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();
    editor.history.undo();
    expect(first).toHaveBeenCalledTimes(2);
    expect(second).not.toHaveBeenCalled();

    stopFirst();
    const hasBlock = jest.spyOn(editor.getDocument().blocks, "hasBlock");
    try {
      editor.blocks.insertBlock({ id: "unrelated", type: "paragraph" }, { parentId: "outside" });
      expect(hasBlock).not.toHaveBeenCalled();
    } finally {
      hasBlock.mockRestore();
    }
  } finally {
    stopFirst();
    stopSecond();
    await panel.destroy();
    await editor.destroy();
  }
});

/**
 * Mounts recursive and shallow observers inside nested panels alongside two absent targets.
 *
 * @returns Editors and subscription handles for the test to mutate and destroy, plus the
 * listener spies for existing, outside and not-yet-created blocks.
 * @throws Rejects if the editor or the initial block hierarchy cannot be created.
 */
async function createObservedPanels() {
  const editor = await createTestEditor();
  editor.blocks.insertBlock({
    id: "page",
    type: "paragraph",
    children: [
      {
        id: "group",
        type: "paragraph",
        children: [{ id: "child", type: "paragraph" }],
      },
    ],
  });
  editor.blocks.insertBlock({
    id: "outside",
    type: "paragraph",
    children: [{ id: "outside-child", type: "paragraph" }],
  });
  const panel = new ChildrenPanel(editor, { rootBlockId: "page" });
  const nested = new ChildrenPanel(panel);
  const recursive = jest.fn();
  const shallow = jest.fn();
  const descendant = jest.fn();
  const initiallyOutside = jest.fn();
  const initiallyAbsent = jest.fn();
  const stopRecursive = nested.blocks.subscribeBlock("group", recursive);
  const stopShallow = nested.blocks.subscribeBlockNode("group", shallow);
  nested.blocks.subscribeBlockNode("child", descendant);
  nested.blocks.subscribeBlockNode("outside-child", initiallyOutside);
  nested.blocks.subscribeBlockNode("future-child", initiallyAbsent);
  return {
    editor,
    panel,
    nested,
    recursive,
    shallow,
    descendant,
    initiallyOutside,
    initiallyAbsent,
    stopRecursive,
    stopShallow,
  };
}

/**
 * Checks entry and undo for observers registered before their blocks were visible.
 *
 * @param observers - Nested panels with an outside child and a pending subscription.
 * @returns Verifies both listeners see entry and exit, including insertion outside the panel.
 */
function expectObserverEntryAndUndo(observers: Awaited<ReturnType<typeof createObservedPanels>>) {
  const { editor, initiallyAbsent, initiallyOutside } = observers;
  editor.blocks.moveBlocks(["outside"], "page", "inside");
  expect(initiallyOutside).toHaveBeenCalledTimes(1);
  editor.history.undo();
  expect(initiallyOutside).toHaveBeenCalledTimes(2);

  editor.blocks.insertBlock(
    {
      id: "future-group",
      type: "paragraph",
      children: [{ id: "future-child", type: "paragraph" }],
    },
    { parentId: "outside" },
  );
  expect(initiallyAbsent).not.toHaveBeenCalled();
  editor.blocks.moveBlocks(["future-group"], "page", "inside");
  expect(initiallyAbsent).toHaveBeenCalledTimes(1);
  editor.history.undo();
  expect(initiallyAbsent).toHaveBeenCalledTimes(2);
}

it("preserves scoped membership, notification depth, undo, nesting, and disposal", async () => {
  const observers = await createObservedPanels();
  const { editor, panel, nested, recursive, shallow, descendant } = observers;
  const { stopRecursive, stopShallow } = observers;
  try {
    editor.blocks.updateBlock("child", { content: "updated" });
    expect(recursive).toHaveBeenCalledTimes(1);
    expect(shallow).not.toHaveBeenCalled();
    expect(descendant).toHaveBeenCalledTimes(1);
    descendant.mockClear();

    editor.blocks.moveBlocks(["group"], "outside", "inside");
    expect(recursive).toHaveBeenCalledTimes(2);
    expect(shallow).toHaveBeenCalledTimes(1);
    expect(descendant).toHaveBeenCalledTimes(1);
    editor.history.undo();
    expect(recursive).toHaveBeenCalledTimes(3);
    expect(shallow).toHaveBeenCalledTimes(2);
    expect(descendant).toHaveBeenCalledTimes(2);

    editor.blocks.removeBlock("group");
    expect(descendant).toHaveBeenCalledTimes(3);
    editor.history.undo();
    expect(descendant).toHaveBeenCalledTimes(4);

    expectObserverEntryAndUndo(observers);

    stopRecursive();
    stopShallow();
    editor.blocks.moveBlocks(["group"], "outside", "inside");
    expect(recursive).toHaveBeenCalledTimes(5);
    expect(shallow).toHaveBeenCalledTimes(4);
  } finally {
    await nested.destroy();
    await panel.destroy();
    await editor.destroy();
  }
});

it("tracks a nested boundary when it or its ancestor leaves the outer panel", async () => {
  const editor = await createTestEditor();
  const boundary = {
    id: "boundary",
    type: "paragraph",
    children: [{ id: "descendant", type: "paragraph" }],
  };
  editor.blocks.insertBlock({
    id: "outer",
    type: "paragraph",
    children: [{ id: "container", type: "paragraph", children: [boundary] }],
  });
  editor.blocks.insertBlock({ id: "outside", type: "paragraph" });
  const outer = new ChildrenPanel(editor, { rootBlockId: "outer" });
  const inner = new ChildrenPanel(outer, { rootBlockId: "boundary" });
  const changed = jest.fn();
  inner.blocks.subscribeBlockNode("descendant", changed);
  try {
    const moves = [
      { id: "boundary", position: "inside" },
      { id: "container", position: "inside" },
      { id: "descendant", position: "after" },
      { id: "boundary", position: "after" },
    ] as const;
    for (const [index, { id, position }] of moves.entries()) {
      if (position === "inside") {
        editor.blocks.moveBlocks([id], "outside", position);
      } else {
        editor.history.batchUpdates(() => {
          editor.blocks.moveBlocks([id], "outside", position);
        });
      }
      expect(inner.blocks.getBlockNode("descendant")).toBeUndefined();
      expect(changed).toHaveBeenCalledTimes(index * 2 + 1);
      editor.history.undo();
      expect(inner.blocks.getBlockNode("descendant")?.id).toBe("descendant");
      expect(changed).toHaveBeenCalledTimes(index * 2 + 2);
    }
  } finally {
    await inner.destroy();
    await outer.destroy();
    await editor.destroy();
  }
});

it("retains included-root and full-document observer semantics", async () => {
  const editor = await createTestEditor();
  editor.blocks.insertBlock({
    id: "root",
    type: "paragraph",
    children: [{ id: "child", type: "paragraph" }],
  });
  const embedding = new EmbeddingPanel(editor, { rootBlockId: "root" });
  const documentPanel = new ChildrenPanel(editor);
  const includedRoot = jest.fn();
  const documentChild = jest.fn();
  embedding.blocks.subscribeBlockNode("root", includedRoot);
  documentPanel.blocks.subscribeBlockNode("child", documentChild);
  try {
    expect(embedding.blocks.getBlockNode("root")?.id).toBe("root");
    editor.blocks.updateBlock("child", { content: "updated" });
    expect(includedRoot).not.toHaveBeenCalled();
    expect(documentChild).toHaveBeenCalledTimes(1);

    editor.blocks.removeBlock("root");
    expect(includedRoot).toHaveBeenCalledTimes(1);
    expect(documentChild).toHaveBeenCalledTimes(2);
    editor.history.undo();
    expect(includedRoot.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(documentChild.mock.calls.length).toBeGreaterThanOrEqual(3);
  } finally {
    await documentPanel.destroy();
    await embedding.destroy();
    await editor.destroy();
  }
});
