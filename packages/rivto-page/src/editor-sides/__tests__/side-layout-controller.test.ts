/** @jest-environment node */
import { SideLayoutController } from "../side-layout-controller";

test("orders items within each block independently of other anchors and columns", () => {
  const layout = new SideLayoutController();
  const notes = layout.addColumn("notes");
  const hints = layout.addColumn("hints");
  const last = notes.append("a", "last");
  const other = notes.append("b", "other");
  const first = notes.prepend("a", "first");
  const hint = hints.append("a", "hint");
  const before = layout.snapshot;
  expect(layout.snapshot).toBe(before);
  const middle = notes.insert("a", 1, "middle");
  const [updated, unchanged] = layout.snapshot;
  expect(unchanged).toBe(before[1]);
  expect(unchanged.items).toEqual([{ id: hint, blockAnchorId: "a", content: "hint" }]);
  expect(updated.items.map(({ id }) => id)).toEqual([first, middle, last, other]);
  expect(before[0].items.map(({ id }) => id)).toEqual([first, last, other]);
  expect(updated.items[0]).toBe(before[0].items[0]);
  expect(notes.remove(hint)).toBe(false);
  expect(notes.remove(middle)).toBe(true);
  notes.clear("a");
  expect(layout.snapshot[0].items).toEqual([{ id: other, blockAnchorId: "b", content: "other" }]);
  notes.clear();
  expect(layout.snapshot[0].items).toEqual([]);
  layout.destroy();
});

test("rejects invalid anchors, positions and duplicate columns without publication", () => {
  const layout = new SideLayoutController();
  const column = layout.addColumn("notes");
  const before = layout.snapshot;
  const notify = jest.fn();
  layout.subscribe(notify);
  expect(() => layout.addColumn("notes")).toThrow();
  expect(() => layout.addColumn(" ")).toThrow();
  expect(() => column.append(" ", "invalid")).toThrow(TypeError);
  for (const index of [-1, 0.1, 1, NaN]) {
    expect(() => column.insert("a", index, "invalid")).toThrow(RangeError);
  }
  column.clear();
  expect(column.remove("missing")).toBe(false);
  expect(layout.snapshot).toBe(before);
  expect(notify).not.toHaveBeenCalled();
  layout.destroy();
});

test("keeps identical column IDs local to a Page and detaches stale handles", () => {
  const first = new SideLayoutController();
  const second = new SideLayoutController();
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

test("releases the layout even when a final subscriber throws", () => {
  const layout = new SideLayoutController();
  const notes = layout.addColumn("notes");
  notes.append("block", "text");
  layout.subscribe(() => {
    throw new Error("Failed to refresh");
  });
  const remaining = jest.fn(() => layout.snapshot);
  layout.subscribe(remaining);
  expect(() => layout.destroy()).toThrow(AggregateError);
  expect(remaining).toHaveReturnedWith([]);
  expect(layout.getColumn("notes")).toBeUndefined();
  expect(() => notes.append("block", "stale")).toThrow(/detached/);
  layout.destroy();
  expect(remaining).toHaveBeenCalledTimes(1);
});

test("uses one controller's ID sequence for valid insertions across columns", () => {
  class TestLayout extends SideLayoutController {
    private nextId = 0;

    /**
     * Allocates predictable IDs across all columns of this test layout.
     *
     * @returns The next sequential item ID.
     */
    protected override generateId(): string {
      return String(++this.nextId);
    }
  }

  const layout = new TestLayout();
  const notes = layout.addColumn("notes");
  const hints = layout.addColumn("hints");
  expect(() => notes.insert("a", 1, "invalid")).toThrow(RangeError);
  expect(notes.append("a", "last")).toBe("1");
  expect(hints.prepend("a", "first")).toBe("2");
  expect(notes.insert("a", 0, "before")).toBe("3");
  layout.destroy();
});
