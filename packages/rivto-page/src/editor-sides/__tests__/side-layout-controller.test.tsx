/** Column ownership, ordering and publication within one mounted Page. */
import { SideLayoutController } from "../side-layout-controller";
import type { SideNodeStore } from "../nodes/side-node-store";

test("keeps per-anchor list order and stable identities across removal", () => {
  const layout = new SideLayoutController();
  const column = layout.addColumn({});
  expect(column.options.id).toEqual(expect.any(String));
  const last = column.append("first", <span>Last</span>);
  const other = column.append("second", "Another anchor");
  const first = column.prepend("first", "First");
  const old = layout.snapshot;
  expect(old).toBe(layout.snapshot);
  const middle = column.insert("first", 1, "Middle");
  expect(layout.snapshot[0]!.items.map(({ id }) => id)).toEqual([first, middle, last, other]);
  expect(old[0]!.items.map(({ id }) => id)).toEqual([first, last, other]);
  expect(column.remove(middle)).toBe(true);
  expect(column.remove(middle)).toBe(false);
  column.clear("first");
  expect(layout.snapshot[0]!.items.map(({ id }) => id)).toEqual([other]);
  column.clear();
  expect(layout.snapshot[0]!.items).toEqual([]);
});

test("notifies only the owning layout and detaches removed columns", () => {
  const layout = new SideLayoutController();
  const listener = jest.fn();
  const unsubscribe = layout.subscribe(listener);
  const left = layout.addColumn({});
  const right = layout.addColumn({});
  const first = left.append("same", "left");
  const second = right.append("same", "right");
  expect(first).not.toBe(second);
  expect(right.remove(first)).toBe(false);
  expect(new SideLayoutController().removeColumn(left)).toBe(false);
  expect(layout.removeColumn(left)).toBe(true);
  expect(layout.removeColumn(left)).toBe(false);
  expect(() => left.append("same", "later")).toThrow("detached");
  expect(listener).toHaveBeenCalledTimes(5);
  unsubscribe();
  layout.destroy();
  layout.destroy();
  expect(layout.snapshot).toEqual([]);
  expect(right.remove(second)).toBe(false);
  expect(() => layout.addColumn({})).toThrow("destroyed");
  expect(listener).toHaveBeenCalledTimes(5);
});

test("rejects invalid insertions before publication", () => {
  const layout = new SideLayoutController();
  const column = layout.addColumn({});
  const previous = layout.snapshot;
  expect(() => column.append(" ", "Bad ID")).toThrow(TypeError);
  for (const index of [-1, 0.1, 1, NaN]) {
    expect(() => column.insert("anchor", index, "Bad index")).toThrow(RangeError);
  }
  expect(layout.snapshot).toBe(previous);
});

/**
 * Emulates synchronous membership notifications from storage for an existing anchor.
 *
 * @returns A host with two saved entries and spies for checking delegated mutations.
 */
function storedColumn() {
  const refs = ["first", "last"].map((id) => ({ id, type: "card" }));
  const unsubscribe = jest.fn();
  let notify: () => void;
  const store = {
    getColumn: () => ({ blocks: new Map([["anchor", refs]]) }),
    subscribeColumn: (_id, listener) => {
      notify = listener;
      return unsubscribe;
    },
    getNode: (id) =>
      refs.some((ref) => ref.id === id) ? { id, type: "card", data: {} } : undefined,
    subscribeNode: jest.fn(),
    insert: jest.fn((_column, _anchor, index, node) => {
      refs.splice(index, 0, { id: node.id, type: node.type });
      notify();
    }),
    remove: jest.fn((id) => {
      refs.splice(
        refs.findIndex((ref) => ref.id === id),
        1,
      );
      notify();
      return true;
    }),
    clear: jest.fn(() => {
      refs.length = 0;
      notify();
    }),
    setData: jest.fn(),
  } satisfies SideNodeStore;
  let next = 0;
  const layout = new SideLayoutController({ store, generateId: () => String(++next) });
  const column = layout.addColumn({ id: "notes" });
  const ids = () => layout.snapshot[0]!.items.map(({ id }) => id);
  return { layout, column, store, unsubscribe, ids };
}

test("late registration restores hidden host order and teardown leaves the document intact", () => {
  const { layout, column, ids, store, unsubscribe } = storedColumn();
  const registration = { type: "card", render: () => null };
  expect(layout.getColumn("notes")).toBe(column);
  expect(ids()).toEqual([]);
  const dispose = layout.register(registration);
  expect(ids()).toEqual(["first", "last"]);
  expect(() => layout.register(registration)).toThrow("duplicate");
  expect(() => layout.register({ ...registration, type: " " })).toThrow("Invalid");
  dispose();
  expect(ids()).toEqual([]);
  layout.register(registration);
  dispose();
  expect(ids()).toEqual(["first", "last"]);
  expect(layout.snapshot[0]!.options.id).toBe("notes");
  layout.removeColumn(column);
  expect(unsubscribe).toHaveBeenCalledTimes(1);
  expect(layout.getColumn("notes")).toBeUndefined();
  layout.addColumn({ id: "notes" });
  expect(ids()).toEqual(["first", "last"]);
  layout.destroy();
  expect(unsubscribe).toHaveBeenCalledTimes(2);
  expect(store.remove).not.toHaveBeenCalled();
  expect(store.clear).not.toHaveBeenCalled();
});

test("inserts into mixed lists and keeps local content before the next surviving stored sibling", () => {
  const { layout, column, store, ids } = storedColumn();
  layout.register({ type: "card", render: () => null });
  const local = column.insert("anchor", 1, "Temporary");
  const saved = layout.insert("notes", "anchor", 2, { type: "card", data: { label: "Middle" } });
  expect(store.insert).toHaveBeenCalledWith("notes", "anchor", 1, {
    id: saved,
    type: "card",
    data: { label: "Middle" },
  });
  expect(ids()).toEqual(["first", local, saved, "last"]);
  store.insert("notes", "anchor", 1, { id: "remote", type: "card", data: {} });
  expect(ids()).toEqual(["first", "remote", local, saved, "last"]);
  expect(layout.remove(saved)).toBe(true);
  expect(store.remove).toHaveBeenCalledWith(saved);
  expect(ids()).toEqual(["first", "remote", local, "last"]);
  const unknown = layout.prepend("notes", "anchor", { type: "future", data: {} });
  expect(ids()).not.toContain(unknown);
  layout.register({ type: "future", render: () => null });
  expect(ids()[0]).toBe(unknown);
  layout.clear("notes", "anchor");
  expect(store.clear).toHaveBeenCalledWith("notes", "anchor");
  expect(ids()).toEqual([]);
  layout.destroy();
});

test("rejects collisions and persistence without a stable storage key", () => {
  const { store } = storedColumn();
  const layout = new SideLayoutController({ store, generateId: () => "same" });
  const a = layout.addColumn({ id: "a" });
  const b = layout.addColumn({ id: "b" });
  expect(() => layout.addColumn({ id: "a" })).toThrow("duplicate");
  expect(a.append("block", "One")).toBe("same");
  expect(() => b.append("block", { type: "card", data: {} })).toThrow("Duplicate");
  const unnamed = new SideLayoutController({ store }).addColumn({});
  expect(() => unnamed.append("block", { type: "card", data: {} })).toThrow("stable");
  const noStore = new SideLayoutController().addColumn({ id: "a" });
  expect(() => noStore.append("block", { type: "card", data: {} })).toThrow("store");
  const occupied = new SideLayoutController({ store, generateId: () => "first" });
  expect(() => occupied.addColumn({ id: "x" }).append("block", "One")).toThrow("duplicate");
  expect(store.insert).not.toHaveBeenCalled();
});

test("a host rejecting a mixed clear or insert leaves local nodes and persisted order intact", () => {
  const { layout, column, ids, store } = storedColumn();
  layout.register({ type: "card", render: () => null });
  const local = column.insert("anchor", 1, "Local");
  store.clear.mockImplementationOnce(() => {
    throw new Error("Read-only document");
  });
  expect(() => column.clear()).toThrow("Read-only document");
  expect(ids()).toEqual(["first", local, "last"]);
  store.insert.mockImplementationOnce(() => {
    throw new Error("Read-only document");
  });
  expect(() => column.append("anchor", { type: "card", data: {} })).toThrow("Read-only document");
  const end = column.append("anchor", "End");
  expect(ids()).toEqual(["first", local, "last", end]);
  layout.destroy();
});

test("routes by column ID without creating missing columns or clearing siblings", () => {
  const layout = new SideLayoutController();
  expect(() => layout.append("missing", "block", "text")).toThrow("Unknown side column");
  expect(layout.snapshot).toHaveLength(0);
  const left = layout.addColumn({ id: "left" });
  layout.addColumn({ id: "right" });
  const a = left.append("block", "A");
  const b = layout.append("right", "block", "B");
  expect(layout.remove(b)).toBe(true);
  expect(layout.remove(b)).toBe(false);
  expect(layout.snapshot[0]!.items[0]!.id).toBe(a);
  layout.clear("left");
  expect(layout.snapshot[0]!.items).toHaveLength(0);
  layout.destroy();
});
