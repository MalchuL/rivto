/** @jest-environment node */
import { TestBlockEditorAdapter } from "../../test-utils/test-block-editor-adapter";
import { SideColumnsController } from "..";

/**
 * Provides existing anchors independently of mounted rows or the display list.
 *
 * @returns A fresh host with nodes used by the controller tests.
 */
function createAdapter(): TestBlockEditorAdapter {
  const adapter = new TestBlockEditorAdapter();
  for (const id of ["a", "b", "block", "not-mounted"]) {
    adapter.setNode(id);
  }
  return adapter;
}

test("orders items within each block independently of other anchors and columns", () => {
  const controller = new SideColumnsController(createAdapter().blocks);
  const notes = controller.addColumn("notes");
  const hints = controller.addColumn("hints");
  const last = notes.append("a", "last");
  const other = notes.append("b", "other");
  const first = notes.prepend("a", "first");
  const hint = hints.append("a", "hint");
  const before = controller.snapshot;
  expect(controller.snapshot).toBe(before);
  const middle = notes.insert("a", 1, "middle");
  const [updated, unchanged] = controller.snapshot;
  expect(unchanged).toBe(before[1]);
  expect(unchanged.items).toEqual([{ id: hint, blockAnchorId: "a", content: "hint" }]);
  expect(updated.items.map(({ id }) => id)).toEqual([first, middle, last, other]);
  expect(before[0].items.map(({ id }) => id)).toEqual([first, last, other]);
  expect(updated.items[0]).toBe(before[0].items[0]);
  expect(notes.remove(hint)).toBe(false);
  expect(notes.remove(middle)).toBe(true);
  notes.clear("a");
  expect(controller.snapshot[0].items).toEqual([
    { id: other, blockAnchorId: "b", content: "other" },
  ]);
  notes.clear();
  expect(controller.snapshot[0].items).toEqual([]);
  controller.destroy();
});

test("keeps the registered component by reference across cached snapshots and edits", () => {
  const controller = new SideColumnsController(createAdapter().blocks);
  const CommentsColumn = jest.fn(() => null);
  const comments = controller.addColumn("comments", CommentsColumn);
  const notes = controller.addColumn("notes");
  const before = controller.snapshot;
  expect(before[0].render).toBe(CommentsColumn);
  expect(before[1]).toStrictEqual({
    id: "notes",
    render: undefined,
    items: [],
  });
  expect(controller.snapshot).toBe(before);

  notes.append("a", "note");
  expect(controller.snapshot[0]).toBe(before[0]);
  comments.append("b", "comment");
  const after = controller.snapshot;
  expect(after[0]).not.toBe(before[0]);
  expect(after[0].render).toBe(CommentsColumn);
  expect(controller.snapshot).toBe(after);
  controller.destroy();
  expect(CommentsColumn).not.toHaveBeenCalled();
});

test("reusing a column ID replaces its component without changing earlier snapshots", () => {
  const controller = new SideColumnsController(createAdapter().blocks);
  const OriginalColumn = jest.fn(() => null);
  const ReplacementColumn = jest.fn(() => null);
  const original = controller.addColumn("notes", OriginalColumn);
  const [before] = controller.snapshot;
  controller.removeColumn(original);
  const replacement = controller.addColumn("notes", ReplacementColumn);
  expect(controller.removeColumn(original)).toBe(false);
  expect(controller.snapshot[0].render).toBe(ReplacementColumn);
  expect(before.render).toBe(OriginalColumn);

  controller.removeColumn(replacement);
  controller.addColumn("notes");
  expect(controller.snapshot[0].render).toBeUndefined();
  controller.destroy();
  expect(OriginalColumn).not.toHaveBeenCalled();
  expect(ReplacementColumn).not.toHaveBeenCalled();
});

test("rejects invalid anchors, positions and duplicate columns without publication", () => {
  const controller = new SideColumnsController(createAdapter().blocks);
  const column = controller.addColumn("notes");
  const before = controller.snapshot;
  const notify = jest.fn();
  controller.subscribe(notify);
  expect(() => controller.addColumn("notes")).toThrow();
  expect(() => controller.addColumn(" ")).toThrow();
  expect(() => column.append(" ", "invalid")).toThrow(TypeError);
  for (const index of [-1, 0.1, 1, NaN]) {
    expect(() => column.insert("a", index, "invalid")).toThrow(RangeError);
  }
  column.clear();
  expect(column.remove("missing")).toBe(false);
  expect(controller.snapshot).toBe(before);
  expect(notify).not.toHaveBeenCalled();
  controller.destroy();
});

test("keeps identical column IDs local to a Page and detaches stale handles", () => {
  const first = new SideColumnsController(createAdapter().blocks);
  const second = new SideColumnsController(createAdapter().blocks);
  const seen: number[] = [];
  const stop = first.subscribe(() => seen.push(first.snapshot[0]?.items.length ?? -1));
  const original = first.addColumn("notes");
  const foreign = second.addColumn("notes");
  expect(first.getColumn("notes")).toBe(original);
  original.append("not-mounted", "text");
  expect(first.removeColumn(foreign)).toBe(false);
  expect(first.removeColumn(original)).toBe(true);
  expect(first.getColumn("notes")).toBeUndefined();
  const replacement = first.addColumn("notes");
  expect(first.removeColumn(original)).toBe(false);
  expect(() => original.append("a", "stale")).toThrow(/detached/);
  stop();
  stop();
  replacement.append("a", "new");
  expect(seen).toEqual([0, 1, -1, 0]);
  const final = jest.fn(() => first.snapshot);
  first.subscribe(final);
  first.destroy();
  first.destroy();
  expect(final).toHaveBeenCalledTimes(1);
  expect(final).toHaveReturnedWith([]);
  expect(() => replacement.append("a", "stale")).toThrow(/detached/);
  expect(() => first.addColumn("late")).toThrow(/destroyed/);
  expect(() => first.subscribe(final)).toThrow(/destroyed/);
  expect(second.getColumn("notes")).toBe(foreign);
  second.destroy();
});

test("releases the controller even when a final subscriber throws", () => {
  const controller = new SideColumnsController(createAdapter().blocks);
  const notes = controller.addColumn("notes");
  notes.append("block", "text");
  controller.subscribe(() => {
    throw new Error("Failed to refresh");
  });
  const remaining = jest.fn(() => controller.snapshot);
  controller.subscribe(remaining);
  expect(() => controller.destroy()).toThrow(AggregateError);
  expect(remaining).toHaveReturnedWith([]);
  expect(controller.getColumn("notes")).toBeUndefined();
  expect(() => notes.append("block", "stale")).toThrow(/detached/);
  controller.destroy();
  expect(remaining).toHaveBeenCalledTimes(1);
});

test("uses one controller's ID sequence for valid insertions across columns", () => {
  class TestSideColumnsController extends SideColumnsController {
    private nextId = 0;

    /**
     * Allocates predictable IDs across all columns of this test controller.
     *
     * @returns The next sequential item ID.
     */
    protected override generateId(): string {
      return String(++this.nextId);
    }
  }

  const controller = new TestSideColumnsController(createAdapter().blocks);
  const notes = controller.addColumn("notes");
  const hints = controller.addColumn("hints");
  expect(() => notes.insert("a", 1, "invalid")).toThrow(RangeError);
  expect(() => notes.append("missing", "invalid")).toThrow(/missing/);
  expect(notes.append("a", "last")).toBe("1");
  expect(hints.prepend("a", "first")).toBe("2");
  expect(notes.insert("a", 0, "before")).toBe("3");
  controller.destroy();
});

test("shares one removal subscription per block and publishes all columns together", () => {
  const adapter = createAdapter();
  const controller = new SideColumnsController(adapter.blocks);
  const notes = controller.addColumn("notes");
  const hints = controller.addColumn("hints");
  notes.append("a", "first");
  notes.prepend("a", "second");
  hints.append("a", "hint");
  hints.append("b", "keep");
  expect(adapter.subscriberCount).toBe(2);
  const before = controller.snapshot;
  const changed = jest.fn(() => controller.snapshot.map((column) => column.items.length));
  controller.subscribe(changed);
  adapter.setBlockIds(["b"]);
  adapter.setNode("a", { collapsed: true });
  expect(controller.snapshot).toBe(before);
  expect(changed).not.toHaveBeenCalled();
  adapter.deleteNode("a");
  expect(changed).toHaveBeenCalledTimes(1);
  expect(changed).toHaveReturnedWith([0, 1]);
  expect(adapter.subscriberCount).toBe(1);
  expect(() => hints.insert("a", 0, "missing")).toThrow(/a/);
  adapter.setNode("a");
  expect(controller.snapshot[0].items).toEqual([]);
  notes.append("a", "new");
  expect(adapter.subscriberCount).toBe(2);
  controller.destroy();
  expect(adapter.subscriberCount).toBe(0);
});

test("releases a watcher only after its last column drops the anchor", () => {
  const adapter = createAdapter();
  const controller = new SideColumnsController(adapter.blocks);
  const notes = controller.addColumn("notes");
  const hints = controller.addColumn("hints");
  const id = notes.append("a", "first");
  hints.append("a", "second");
  expect(notes.remove(id)).toBe(true);
  expect(adapter.subscriberCount).toBe(1);
  hints.clear("a");
  expect(adapter.subscriberCount).toBe(0);
  notes.append("a", "third");
  notes.append("b", "fourth");
  notes.clear();
  expect(adapter.subscriberCount).toBe(0);
  hints.append("a", "last");
  controller.removeColumn(hints);
  expect(adapter.subscriberCount).toBe(0);
  controller.destroy();
});

test("uses host membership for each insertion and waits for canonical removal", () => {
  const adapter = createAdapter();
  const hasBlock = jest.fn(() => true);
  const stop = jest.fn();
  const subscribeBlockRemoval = jest.fn((_id: string, _listener: () => void) => stop);
  const controller = new SideColumnsController({
    ...adapter.blocks,
    hasBlock,
    subscribeBlockRemoval,
  });
  const notes = controller.addColumn("notes");
  notes.append("a", "first");
  const before = controller.snapshot;
  hasBlock.mockReturnValue(false);
  expect(() => notes.prepend("a", "denied")).toThrow();
  expect(controller.snapshot).toBe(before);
  expect(adapter.blocks.getBlockNode).not.toHaveBeenCalled();
  expect(adapter.blocks.subscribeBlockNode).not.toHaveBeenCalled();
  expect(subscribeBlockRemoval).toHaveBeenCalledTimes(1);
  subscribeBlockRemoval.mock.calls[0][1]();
  expect(controller.snapshot[0].items).toEqual([]);
  expect(stop).toHaveBeenCalledTimes(1);
  controller.destroy();
});

test("rejects a block deleted while the removal observer is being attached", () => {
  const adapter = createAdapter();
  const stop = jest.fn();
  const controller = new SideColumnsController({
    ...adapter.blocks,
    subscribeBlockRemoval: (id, onRemove) => {
      adapter.deleteNode(id);
      onRemove();
      return stop;
    },
  });
  const notes = controller.addColumn("notes");
  const before = controller.snapshot;
  expect(() => notes.append("a", "racing")).toThrow();
  expect(controller.snapshot).toBe(before);
  expect(stop).toHaveBeenCalledTimes(1);
  controller.destroy();
});

test("attempts every block disposer and final notification after a cleanup failure", () => {
  const adapter = createAdapter();
  const released: string[] = [];
  const controller = new SideColumnsController({
    ...adapter.blocks,
    subscribeBlockRemoval: (id) => () => {
      released.push(id);
      if (id === "a") {
        throw new Error("Cannot detach");
      }
    },
  });
  const column = controller.addColumn("notes");
  column.append("a", "first");
  column.append("b", "second");
  const changed = jest.fn(() => controller.snapshot);
  controller.subscribe(changed);
  expect(() => controller.destroy()).toThrow(AggregateError);
  expect(released).toEqual(["a", "b"]);
  expect(changed).toHaveReturnedWith([]);
  controller.destroy();
  expect(changed).toHaveBeenCalledTimes(1);
});
