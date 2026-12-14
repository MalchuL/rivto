/** Column ownership, ordering and publication within one mounted Page. */
import { SideLayoutController } from "../side-layout-controller";
import type { SideNodeStore } from "../side-node-store";

test("keeps per-anchor list order and stable identities across removal", () => {
  const layout = new SideLayoutController();
  const column = layout.addColumn({ position: "center" });
  expect(column.options).toEqual({
    id: expect.any(String),
    resize: "none",
    position: "center",
    width: 280,
    gap: 8,
    offset: 0,
    spacing: "reserve",
    alignment: "center",
    overlap: "down",
  });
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
  const left = layout.addColumn({ position: "left", gap: 0, width: "60%" });
  const right = layout.addColumn({ position: "right" });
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
  expect(() => layout.addColumn({ position: "right" })).toThrow("destroyed");
  expect(listener).toHaveBeenCalledTimes(5);
});

test("rejects malformed geometry and invalid insertions before publication", () => {
  const layout = new SideLayoutController();
  for (const invalid of [
    { gap: -1 },
    { offset: NaN },
    { width: 0 },
    { width: Infinity },
    { width: "-2%" as const },
  ]) {
    expect(() => layout.addColumn({ position: "center", ...invalid })).toThrow(RangeError);
  }
  const column = layout.addColumn({ position: "right" });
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
    getColumn: () => ({ blocks: new Map([["anchor", refs]]), width: 310 }),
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
    setNodeWidth: jest.fn(),
    setColumnWidth: jest.fn(),
    setData: jest.fn(),
  } satisfies SideNodeStore;
  let next = 0;
  const layout = new SideLayoutController({ store, generateId: () => String(++next) });
  const column = layout.addColumn({ id: "notes", position: "right", width: 240, resize: "column" });
  const ids = () => layout.snapshot[0]!.items.map(({ id }) => id);
  return { layout, column, store, unsubscribe, ids };
}

test("late registration restores hidden host order and teardown leaves the document intact", () => {
  const { layout, column, ids, store, unsubscribe } = storedColumn();
  const registration = { type: "card", render: () => null };
  expect(layout.getColumn("notes")).toBe(column);
  expect(ids()).toEqual([]);
  const dispose = column.register(registration);
  expect(ids()).toEqual(["first", "last"]);
  expect(() => column.register(registration)).toThrow("duplicate");
  expect(() => column.register({ ...registration, type: " " })).toThrow("Invalid");
  dispose();
  expect(ids()).toEqual([]);
  column.register(registration);
  dispose();
  expect(ids()).toEqual(["first", "last"]);
  expect(layout.snapshot[0]!.options.width).toBe(310);
  layout.snapshot[0]!.setWidth!(350);
  expect(store.setColumnWidth).toHaveBeenCalledWith("notes", 350);
  layout.removeColumn(column);
  expect(unsubscribe).toHaveBeenCalledTimes(1);
  expect(layout.getColumn("notes")).toBeUndefined();
  const second = layout.addColumn({ id: "notes", position: "left" });
  second.register(registration);
  expect(ids()).toEqual(["first", "last"]);
  layout.destroy();
  expect(unsubscribe).toHaveBeenCalledTimes(2);
  expect(store.remove).not.toHaveBeenCalled();
  expect(store.clear).not.toHaveBeenCalled();
});

test("inserts into mixed lists and keeps local content before the next surviving stored sibling", () => {
  const { layout, column, store, ids } = storedColumn();
  column.register({ type: "card", render: () => null });
  const local = column.insert("anchor", 1, "Temporary");
  const saved = column.insert("anchor", 2, { type: "card", data: { label: "Middle" } });
  expect(store.insert).toHaveBeenCalledWith("notes", "anchor", 1, {
    id: saved,
    type: "card",
    data: { label: "Middle" },
  });
  expect(ids()).toEqual(["first", local, saved, "last"]);
  store.insert("notes", "anchor", 1, { id: "remote", type: "card", data: {} });
  expect(ids()).toEqual(["first", "remote", local, saved, "last"]);
  expect(column.remove(saved)).toBe(true);
  expect(store.remove).toHaveBeenCalledWith(saved);
  expect(ids()).toEqual(["first", "remote", local, "last"]);
  const unknown = column.prepend("anchor", { type: "future", data: {} });
  expect(ids()).not.toContain(unknown);
  column.register({ type: "future", render: () => null });
  expect(ids()[0]).toBe(unknown);
  column.clear("anchor");
  expect(store.clear).toHaveBeenCalledWith("notes", "anchor");
  expect(ids()).toEqual([]);
  layout.destroy();
});

test("rejects collisions and persistence without a stable storage key", () => {
  const { store } = storedColumn();
  const layout = new SideLayoutController({ store, generateId: () => "same" });
  const a = layout.addColumn({ id: "a", position: "left" });
  const b = layout.addColumn({ id: "b", position: "right" });
  expect(() => layout.addColumn({ id: "a", position: "right" })).toThrow("duplicate");
  expect(a.append("block", "One")).toBe("same");
  expect(() => b.append("block", { type: "card", data: {} })).toThrow("Duplicate");
  const unnamed = new SideLayoutController({ store }).addColumn({ position: "left" });
  expect(() => unnamed.append("block", { type: "card", data: {} })).toThrow("stable");
  const noStore = new SideLayoutController().addColumn({ id: "a", position: "right" });
  expect(() => noStore.append("block", { type: "card", data: {} })).toThrow("store");
  const occupied = new SideLayoutController({ store, generateId: () => "first" });
  expect(() => occupied.addColumn({ id: "x", position: "left" }).append("block", "One")).toThrow(
    "duplicate",
  );
  expect(store.insert).not.toHaveBeenCalled();
});

test("a host rejecting a mixed clear or insert leaves local nodes and persisted order intact", () => {
  const { layout, column, ids, store } = storedColumn();
  column.register({ type: "card", render: () => null });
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
