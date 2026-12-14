/** Shared side-node order, addressed reads and history through the public demo adapter. */
import assert from "node:assert/strict";
import test from "node:test";
import { YjsDoc } from "@chulane/crdt-doc";
import { DocumentModelImpl } from "@chulane/document-model";
import { SideNodeStore } from "../src/editor-sides/side-node-store.ts";

/**
 * Exchanges updates captured before either peer receives the other's pending edits.
 *
 * @param left - First peer using the shared document history.
 * @param right - Independently edited second peer.
 * @returns Both clients have applied the two snapshots.
 */
function sync(left: YjsDoc, right: YjsDoc): void {
  const update = left.getSnapshot();
  left.applySnapshot(right.getSnapshot());
  right.applySnapshot(update);
}

/**
 * Prepares one document before replication, optionally through a portable restore.
 *
 * @param restore - Use a portable snapshot to materialize fresh shared containers.
 * @returns Stores and adapters for concurrent edits to the same synchronized base.
 */
async function peers(restore: boolean) {
  const a = new YjsDoc("a");
  const b = new YjsDoc("b");
  const leftDoc = new DocumentModelImpl(a);
  const rightDoc = new DocumentModelImpl(b);
  const left = new SideNodeStore(leftDoc);
  const right = new SideNodeStore(rightDoc);
  if (restore) {
    const original = new DocumentModelImpl(new YjsDoc("fixture"));
    new SideNodeStore(original).prepare();
    leftDoc.loadSnapshot(original.getSnapshot());
    await original.destroy();
  } else {
    left.prepare();
  }
  b.applySnapshot(a.getSnapshot());
  return { a, b, left, right, leftDoc, rightDoc };
}

for (const restore of [false, true]) {
  test(`merges first inserts into an empty anchor with portable restore = ${restore}`, async () => {
    const { a, b, left, right, leftDoc, rightDoc } = await peers(restore);
    try {
      left.insert("primary", "a", 0, { id: "left", type: "note", data: {} });
      right.insert("primary", "a", 0, { id: "right", type: "comment", data: { messages: {} } });
      left.setColumnWidth("primary", 340);
      right.setColumnWidth("secondary", 210);
      sync(a, b);
      const positions = left.getColumn("primary");
      assert.deepEqual(positions, right.getColumn("primary"));
      assert.deepEqual(
        positions.blocks
          .get("a")
          ?.map(({ id }) => id)
          .sort(),
        ["left", "right"],
      );
      assert.equal(right.getColumn("primary").width, 340);
      assert.equal(left.getColumn("secondary").width, 210);
      left.setData("right", ["messages", "a"], { content: "A" });
      right.setData("right", ["messages", "b"], { content: "B" });
      left.setData("right", "resolved", true);
      right.setNodeWidth("right", 420);
      sync(a, b);
      assert.deepEqual(left.getNode("right"), right.getNode("right"));
      assert.deepEqual(left.getNode("right"), {
        id: "right",
        type: "comment",
        width: 420,
        data: { resolved: true, messages: { a: { content: "A" }, b: { content: "B" } } },
      });
      left.remove("right");
      right.setData("right", "resolved", false);
      right.setNodeWidth("right", 230);
      sync(a, b);
      right.setData("right", ["messages", "c"], { content: "C" });
      assert.equal(left.getNode("right"), undefined);
      assert.equal(right.getNode("right"), undefined);
      assert.deepEqual(right.getColumn("primary").blocks.get("a"), [{ id: "left", type: "note" }]);
    } finally {
      await Promise.all([leftDoc.destroy(), rightDoc.destroy()]);
    }
  });
}

test("shares a stable snapshot until addressed changes and ignores unrelated document writes", async () => {
  const document = new DocumentModelImpl(new YjsDoc("store"));
  const store = new SideNodeStore(document);
  try {
    assert.equal(document.pluginData.get("editor_sides"), undefined);
    store.prepare();
    store.insert("col", "a", 0, { id: "one", type: "a", data: { flag: false } });
    store.insert("col", "b", 0, { id: "two", type: "b", data: {} });
    const snapshot = store.getNode("one");
    assert.equal(store.getNode("one"), snapshot);
    let nodeCalls = 0;
    let columnCalls = 0;
    const stop = store.subscribeNode("one", () => nodeCalls++);
    const stopColumn = store.subscribeColumn("col", () => columnCalls++);
    document.pluginData.set("unrelated", true);
    document.blocks.insertBlock({ type: "paragraph" });
    store.setData("two", "something", true);
    store.setColumnWidth("other", 220);
    assert.equal(store.getNode("one"), snapshot);
    assert.equal(nodeCalls, 0);
    document.history.batchUpdates(() => {
      store.setData("one", "flag", true);
      store.setNodeWidth("one", 330);
    });
    assert.equal(columnCalls, 0);
    assert.equal(nodeCalls, 1);
    assert.notEqual(store.getNode("one"), snapshot);
    assert.equal(store.getNode("one")?.width, 330);
    document.history.undo();
    assert.deepEqual(store.getNode("one"), snapshot);
    document.history.redo();
    assert.equal(store.getNode("one")?.width, 330);
    store.setColumnWidth("col", 210);
    assert.equal(columnCalls, 1);
    stop();
    stopColumn();
    store.remove("one");
    assert.equal(store.getNode("one"), undefined);
    assert.equal(columnCalls, 1);
    assert.equal(nodeCalls, 3);
  } finally {
    await document.destroy();
  }
});

test("clears one anchor and restores membership and owned content together with undo", async () => {
  const document = new DocumentModelImpl(new YjsDoc("clear"));
  try {
    const store = new SideNodeStore(document, ({ id }) => document.pluginData.delete(id));
    for (const [id, anchor] of [
      ["one", "a"],
      ["two", "a"],
      ["three", "b"],
    ] as const) {
      document.pluginData.set(id, true);
      store.insert("col", anchor, 0, { id, type: "unknown", data: {} });
    }
    const before = document.getSnapshot();
    assert.deepEqual(
      store
        .getColumn("col")
        .blocks.get("a")
        ?.map(({ id }) => id),
      ["two", "one"],
    );
    store.clear("col", "a");
    assert.deepEqual([...store.getColumn("col").blocks.keys()], ["b"]);
    assert.equal(document.pluginData.get("one"), undefined);
    assert.equal(document.pluginData.get("three"), true);
    document.history.undo();
    assert.deepEqual(document.getSnapshot(), before);
    document.history.redo();
    assert.equal(store.getNode("two"), undefined);
    store.clear("col");
    assert.equal(store.getColumn("col").blocks.size, 0);
  } finally {
    await document.destroy();
  }
});

test("rejects malformed restored membership before editing or releasing extension content", async () => {
  const document = new DocumentModelImpl(new YjsDoc("invalid-order"));
  const removed: string[] = [];
  const store = new SideNodeStore(document, ({ id }) => removed.push(id));
  try {
    const item = { columnId: "col", blockAnchorId: "a", id: "one" };
    const nodes = { one: { type: "note", data: {} } };
    for (const malformed of [
      {},
      { order: 42 },
      { order: [null, item] },
      { order: [item, item] },
      { order: [{ ...item, id: "__proto__" }] },
      { order: [{ ...item, columnId: "constructor" }] },
      { order: [{ ...item, blockAnchorId: " " }] },
    ]) {
      const restored = { columns: {}, nodes, ...malformed };
      document.loadSnapshot({ version: 9, pluginData: { editor_sides: restored } });
      assert.equal(store.getColumn("col").blocks.size, 0);
      assert.throws(() => store.prepare(), TypeError);
      assert.throws(
        () => store.insert("col", "a", 0, { id: "two", type: "note", data: {} }),
        TypeError,
      );
      assert.throws(() => store.remove("one"), TypeError);
      assert.throws(() => store.clear("col"), TypeError);
      assert.deepEqual(document.pluginData.get("editor_sides"), restored);
    }
    assert.deepEqual(removed, []);
  } finally {
    await document.destroy();
  }
});

test("supports nested extension fields only on portable records", async () => {
  const document = new DocumentModelImpl(new YjsDoc("field-validation"));
  const store = new SideNodeStore(document);
  try {
    for (const data of [false, null, [], "value", { invalid: NaN }]) {
      assert.throws(
        () => store.insert("col", "a", 0, { id: "one", type: "note", data }),
        TypeError,
      );
    }
    assert.equal(document.pluginData.get("editor_sides"), undefined);
    const node = { id: "one", type: "note", data: { nested: { retained: 2 } } };
    store.insert("col", "a", 0, node);
    assert.throws(() => store.setData("one", [], {}), TypeError);
    assert.throws(() => store.deleteData("one", []), TypeError);
    assert.throws(() => store.setData("one", ["nested", "__proto__"], 3), TypeError);
    store.setData("one", ["nested", "field"], true);
    assert.deepEqual(store.getNode("one")?.data, { nested: { retained: 2, field: true } });
    store.deleteData("one", ["nested", "field"]);
    assert.deepEqual(store.getNode("one"), node);
    document.pluginData.setField("editor_sides", ["nodes", "one", "data"], null);
    assert.equal(store.getNode("one"), undefined);
  } finally {
    await document.destroy();
  }
});
