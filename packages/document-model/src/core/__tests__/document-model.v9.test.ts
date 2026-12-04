/**
 * Verifies schema-v9 storage, atomic writes, collaboration, and path-cache repair.
 * Uses generic storage primitives; editor feature policies are tested with their
 * public managers so document tests do not depend on outline commands.
 */
import * as Y from "yjs";
import { YjsDoc, type CRDTDoc } from "@chulane/crdt-doc";
import { DocumentModelImpl } from "../document-model";
import { DocumentBlockManager, DocumentElementManager } from "../managers";
import type { BlockInput, BlockPatch, ElementInput } from "../types";

const exchangeUpdates = (left: YjsDoc, right: YjsDoc): void => {
  const leftState = Y.encodeStateAsUpdate(left.doc);
  const rightState = Y.encodeStateAsUpdate(right.doc);
  Y.applyUpdate(left.doc, rightState);
  Y.applyUpdate(right.doc, leftState);
};

describe("DocumentModelImpl schema v9 Markdown storage", () => {
  it("includes subclass-created block and element managers in snapshots and undo history", async () => {
    class ApplicationBlocks extends DocumentBlockManager {
      /**
       * Returns the fixture's deterministic application block ID.
       *
       * @returns The application-block ID.
       */
      protected override generateId(): string {
        return "application-block";
      }
      /**
       * Adds the fixture's prepared marker to a block input.
       *
       * @param block - Block snapshot or input used by this operation.
       * @returns Input with the application preparation marker.
       */
      protected override prepareBlock(block: BlockInput): BlockInput {
        return { ...block, props: { prepared: true } };
      }
    }
    class ApplicationElements extends DocumentElementManager {
      /**
       * Returns the fixture's deterministic application element ID.
       *
       * @returns The application-element ID.
       */
      protected override generateId(): string {
        return "application-element";
      }
      /**
       * Adds the fixture's prepared marker to an element input.
       *
       * @param input - Creation or update fields for this operation.
       * @returns Input with the application preparation marker.
       */
      protected override prepareElement(input: ElementInput): ElementInput {
        return { ...input, props: { prepared: true } };
      }
    }
    class ApplicationDocument extends DocumentModelImpl {
      /**
       * Creates the fixture's application-specific block manager.
       *
       * @param crdt - CRDT document backing the manager.
       * @returns A block manager bound to the supplied CRDT document.
       */
      protected override createBlockManager(crdt: CRDTDoc): DocumentBlockManager {
        return new ApplicationBlocks(crdt);
      }
      /**
       * Creates the fixture's application-specific element manager.
       *
       * @param crdt - CRDT document backing the manager.
       * @returns An element manager bound to the supplied CRDT document.
       */
      protected override createElementManager(crdt: CRDTDoc): DocumentElementManager {
        return new ApplicationElements(crdt);
      }
    }
    const model = new ApplicationDocument(new YjsDoc("application-managers"));
    model.history.batchUpdates(() => {
      model.blocks.insertBlock({ type: "paragraph", content: "Created by application" });
      model.elements.insertElement({
        type: "shape",
        frame: { x: 0, y: 0, width: 10, height: 10 },
        zIndex: 0,
      });
    });
    const snapshot = model.getSnapshot();
    expect(snapshot.blocks[0]?.id).toBe("application-block");
    expect(snapshot.elements[0]?.id).toBe("application-element");
    expect(snapshot.blocks[0]?.props).toEqual({ prepared: true });
    expect(snapshot.elements[0]?.props).toEqual({ prepared: true });
    model.history.undo();
    expect(model.getSnapshot()).toMatchObject({ blocks: [], elements: [] });
    model.history.redo();
    expect(model.getSnapshot()).toEqual(snapshot);
    await model.destroy();
  });

  it("rejects unsupported snapshot versions before mutating the document", () => {
    const doc = new YjsDoc("unsupported-version");
    const model = new DocumentModelImpl(doc);
    model.blocks.insertBlock({ id: "preserved", type: "paragraph" });

    expect(() => model.loadSnapshot({ version: 5, blocks: [] } as never)).toThrow(
      "Unsupported Rivto document snapshot version: 5",
    );
    expect(model.blocks.hasBlock("preserved")).toBe(true);
    void doc.destroy();
  });

  it("loads, removes, and recreates blocks around a valid empty document", () => {
    const doc = new YjsDoc("empty-document");
    const model = new DocumentModelImpl(doc);

    expect("getBlocks" in model).toBe(false);
    expect("createLink" in model).toBe(false);
    expect(model.blocks.getBlocks()).toEqual([]);
    expect(model.blocks.getRootIds()).toEqual([]);

    model.loadSnapshot({ version: 9, blocks: [] });
    const block = model.blocks.insertBlock({ id: "only", type: "paragraph", content: "Only" });
    model.blocks.removeBlock(block.id);

    expect(model.blocks.getBlocks()).toEqual([]);
    expect(model.blocks.getRootIds()).toEqual([]);
    expect(model.getSnapshot()).toMatchObject({ version: 9, blocks: [] });
    expect(model.blocks.insertBlock({ id: "later", type: "paragraph" }).id).toBe("later");
    doc.destroy();
  });

  it("round-trips opaque list state in schema v9", () => {
    const sourceDoc = new YjsDoc("list-snapshot-source");
    const source = new DocumentModelImpl(sourceDoc);
    source.loadSnapshot({
      version: 9,
      blocks: [
        {
          id: "listed",
          type: "paragraph",
          listProps: { collapsed: false, type: "checkbox", checked: true },
          props: {},
          pluginData: {},
          content: "Task",
          children: [],
        },
      ],
    });
    expect(source.blocks.getBlockNode("listed")?.listProps).toEqual({
      collapsed: false,
      type: "checkbox",
      checked: true,
    });

    const targetDoc = new YjsDoc("list-snapshot-target");
    const target = new DocumentModelImpl(targetDoc);
    target.loadSnapshot(source.getSnapshot());
    expect(target.blocks.getBlockNode("listed")?.listProps).toEqual({
      collapsed: false,
      type: "checkbox",
      checked: true,
    });
    sourceDoc.destroy();
    targetDoc.destroy();
  });

  it("round-trips and collaboratively merges first-class elements without block layout", () => {
    const sourceDoc = new YjsDoc("element-snapshot-source");
    const source = new DocumentModelImpl(sourceDoc);
    source.blocks.insertBlock({ id: "content", type: "paragraph", content: "Card" });
    source.elements.insertElement({
      id: "card",
      type: "block",
      frame: { x: -20, y: 30, width: 320, height: 140 },
      zIndex: 2,
      props: { startBlockId: "content", endBlockId: "content" },
    });
    const snapshot = source.getSnapshot();
    expect(snapshot.version).toBe(9);
    expect(snapshot.elements).toEqual([expect.objectContaining({ id: "card", type: "block" })]);
    expect(snapshot.blocks[0]).not.toHaveProperty("layout");

    const targetDoc = new YjsDoc("element-snapshot-target");
    const target = new DocumentModelImpl(targetDoc);
    target.loadSnapshot(snapshot);
    expect(target.getSnapshot()).toEqual(snapshot);
    targetDoc.destroy();

    const peerDoc = new YjsDoc("element-collaboration-peer");
    const peer = new DocumentModelImpl(peerDoc);
    Y.applyUpdate(peerDoc.doc, Y.encodeStateAsUpdate(sourceDoc.doc));
    peer.elements.updateElement("card", { frame: { x: 80 }, props: { title: "Shared" } });
    Y.applyUpdate(sourceDoc.doc, Y.encodeStateAsUpdate(peerDoc.doc));
    expect(source.elements.getElementNode("card")).toEqual(peer.elements.getElementNode("card"));
    expect(source.elements.getElementNode("card")).toMatchObject({
      frame: { x: 80 },
      props: { startBlockId: "content", endBlockId: "content", title: "Shared" },
    });
    sourceDoc.destroy();
    peerDoc.destroy();
  });

  it("converges when a remote client removes the final block", () => {
    const docA = new YjsDoc("empty-remote-a");
    const docB = new YjsDoc("empty-remote-b");
    const modelA = new DocumentModelImpl(docA);
    const modelB = new DocumentModelImpl(docB);
    modelA.blocks.insertBlock({ id: "only", type: "paragraph" });
    exchangeUpdates(docA, docB);

    modelB.blocks.removeBlock("only");
    exchangeUpdates(docA, docB);

    expect(modelA.blocks.getBlocks()).toEqual([]);
    expect(modelB.blocks.getBlocks()).toEqual([]);
    docA.destroy();
    docB.destroy();
  });

  it("uses the placement index for reads and lazily repairs nested block paths", () => {
    const doc = new YjsDoc("lazy-paths");
    const model = new DocumentModelImpl(doc);
    model.blocks.insertBlock({
      id: "parent",
      type: "paragraph",
      children: [{ id: "child", type: "paragraph", content: "Child" }],
    });
    model.blocks.insertBlock({ id: "target", type: "paragraph" });
    const blockManager = model.blocks as unknown as {
      /**
       * Finds a block's structural path for this hierarchy assertion.
       *
       * @param id - Stable ID of the record or registration to access.
       * @returns Child indexes from the root, or undefined when absent.
       */
      findPath(id: string): readonly number[] | undefined;
    };
    const findPath = jest.spyOn(blockManager, "findPath");

    expect(model.blocks.getBlockNode("child")?.content).toBe("Child");
    expect(findPath).not.toHaveBeenCalled();
    expect(model.blocks.getBlockNode("child")?.id).toBe("child");
    expect(findPath).not.toHaveBeenCalled();

    model.blocks.moveBlock("child", "target", "inside");
    const searchesBeforeRepair = findPath.mock.calls.length;
    expect(model.blocks.getParentId("child")).toBe("target");
    // Parent and child reads use the focused hierarchy index; location paths
    // are repaired only by operations that need a containing array.
    expect(findPath).toHaveBeenCalledTimes(searchesBeforeRepair);
    expect(model.blocks.getRootIds()).toEqual(["parent", "target"]);
    expect(model.blocks.getBlockNode("target")?.childIds).toEqual(["child"]);
    model.blocks.updateBlock("target", { listProps: { collapsed: true } });
    expect(model.blocks.getBlockNode("target")?.listProps.collapsed).toBe(true);
    model.blocks.updateBlock("target", { listProps: { collapsed: false } });

    model.blocks.removeBlock("child");
    expect(model.blocks.hasBlock("child")).toBe(false);
    doc.destroy();
  });

  it("repairs cached paths after a remote structural update", () => {
    const docA = new YjsDoc("lazy-path-a");
    const docB = new YjsDoc("lazy-path-b");
    const modelA = new DocumentModelImpl(docA);
    const modelB = new DocumentModelImpl(docB);
    modelA.blocks.insertBlock({ id: "left", type: "paragraph" });
    modelA.blocks.insertBlock(
      { id: "child", type: "paragraph" },
      modelA.blocks.getInsertionDestinationAfter("left"),
    );
    modelA.blocks.moveBlock("child", "left", "inside");
    modelA.blocks.insertBlock(
      { id: "right", type: "paragraph" },
      modelA.blocks.getInsertionDestinationAfter("left"),
    );
    Y.applyUpdate(docB.doc, Y.encodeStateAsUpdate(docA.doc));

    expect(modelA.blocks.getParentId("child")).toBe("left");
    modelB.blocks.moveBlock("child", "right", "inside");
    Y.applyUpdate(docA.doc, Y.encodeStateAsUpdate(docB.doc));

    expect(modelA.blocks.getParentId("child")).toBe("right");
    expect(modelA.blocks.getBlockNode("child")?.id).toBe("child");
    docA.destroy();
    docB.destroy();
  });

  it("releases cached paths when a peer deletes a subtree", async () => {
    const doc = new YjsDoc("path-deletion");
    const peerDoc = new YjsDoc("path-deletion-peer");
    const model = new DocumentModelImpl(doc);
    const peer = new DocumentModelImpl(peerDoc);
    model.blocks.insertBlock({
      id: "removed",
      type: "paragraph",
      children: [{ id: "child", type: "paragraph" }],
    });
    model.blocks.insertBlock({ id: "kept", type: "paragraph" });
    doc.transact(() => {
      expect(model.blocks.getParentId("removed")).toBeNull();
      expect(model.blocks.getParentId("child")).toBe("removed");
      expect(model.blocks.getParentId("kept")).toBeNull();
    });
    const paths = Reflect.get(Reflect.get(model.blocks, "cache"), "paths");
    expect([...paths.keys()]).toEqual(["removed", "child", "kept"]);

    exchangeUpdates(doc, peerDoc);
    peer.blocks.removeBlock("removed");
    exchangeUpdates(doc, peerDoc);

    expect(model.blocks.getRootIds()).toEqual(["kept"]);
    expect(model.blocks.hasBlock("child")).toBe(false);
    expect([...paths.keys()]).toEqual(["kept"]);
    await Promise.all([model.destroy(), peer.destroy()]);
  });

  it("repairs cached paths after reparenting, deletion, undo, and redo", async () => {
    const doc = new YjsDoc("lazy-path-history");
    const model = new DocumentModelImpl(doc);
    model.blocks.insertBlock({ id: "parent", type: "paragraph" });
    model.blocks.insertBlock(
      { id: "child", type: "paragraph" },
      model.blocks.getInsertionDestinationAfter("parent"),
    );
    const history = model.history;
    history.clear();

    expect(model.blocks.getParentId("child")).toBeNull();
    model.blocks.moveBlock("child", "parent", "inside");
    expect(model.blocks.getParentId("child")).toBe("parent");
    model.blocks.moveBlock("child", "parent", "after");
    expect(model.blocks.getParentId("child")).toBeNull();

    history.clear();
    model.blocks.moveBlock("child", "parent", "inside");
    expect(model.blocks.getParentId("child")).toBe("parent");
    history.undo();
    expect(model.blocks.getParentId("child")).toBeNull();
    history.redo();
    expect(model.blocks.getParentId("child")).toBe("parent");

    history.clear();
    model.blocks.removeBlock("child");
    expect(model.blocks.hasBlock("child")).toBe(false);
    history.undo();
    expect(model.blocks.getParentId("child")).toBe("parent");

    await model.destroy();
  });

  it("preflights sequential placements against simulated parents before any write", () => {
    const doc = new YjsDoc("placement-preflight");
    const model = new DocumentModelImpl(doc);
    model.blocks.insertBlock({ id: "left", type: "paragraph" });
    model.blocks.insertBlock({ id: "right", type: "paragraph" });
    const before = model.getSnapshot();
    expect(() =>
      model.blocks.moveBlocks([
        { id: "left", targetId: "right", position: "inside" },
        { id: "right", targetId: "left", position: "inside" },
      ]),
    ).toThrow(/descendant/);
    expect(model.getSnapshot()).toEqual(before);
    expect(() =>
      model.blocks.moveBlocks([
        { id: "left", targetId: "right", position: "inside" },
        { id: "right", targetId: "missing", position: "after" },
      ]),
    ).toThrow("Target block missing not found");
    expect(model.getSnapshot()).toEqual(before);
    doc.destroy();
  });

  it("applies sequential moves so later placements see earlier parents", () => {
    const doc = new YjsDoc("sequential-moves");
    const model = new DocumentModelImpl(doc);
    model.blocks.insertBlock({ id: "parent", type: "paragraph" });
    model.blocks.insertBlock({ id: "child", type: "paragraph" });
    model.blocks.insertBlock({ id: "extra", type: "paragraph" });
    model.blocks.moveBlocks([
      { id: "child", targetId: "parent", position: "inside" },
      { id: "extra", targetId: "child", position: "after" },
    ]);
    expect(model.blocks.getBlockNode("parent")?.childIds).toEqual(["child", "extra"]);
    expect(model.blocks.getRootIds()).toEqual(["parent"]);
    doc.destroy();
  });

  it.each([3, 200])("moves %i contiguous siblings with one deletion and insertion", (count) => {
    const doc = new YjsDoc("range-move");
    const model = new DocumentModelImpl(doc);
    const ids = Array.from({ length: count }, (value, index) => `block-${index}`);
    model.blocks.insertBlock({ id: "target", type: "paragraph" });
    ids.forEach((id) => model.blocks.insertBlock({ id, type: "paragraph" }));
    model.blocks.insertBlock({ id: "tail", type: "paragraph" });
    const roots = doc.doc.getArray<string>("rivto.editor.roots");
    const deletion = jest.spyOn(roots, "delete");
    const insertion = jest.spyOn(roots, "insert");

    // An open transaction exercises live parent indexing for the large batch.
    doc.transact(() =>
      model.blocks.moveBlocks(
        [...ids].reverse().map((id) => ({
          id,
          targetId: "tail",
          position: "after" as const,
        })),
      ),
    );

    expect(model.blocks.getRootIds()).toEqual(["target", "tail", ...ids]);
    expect(deletion).toHaveBeenCalledTimes(1);
    expect(deletion).toHaveBeenCalledWith(1, count);
    expect(insertion).toHaveBeenCalledTimes(1);
    expect(insertion).toHaveBeenCalledWith(2, ids);
    deletion.mockRestore();
    insertion.mockRestore();
    doc.destroy();
  });

  it("provides direct block getters", () => {
    const doc = new YjsDoc("direct-getters");
    const model = new DocumentModelImpl(doc);
    model.blocks.insertBlock({ id: "from", type: "paragraph" });
    model.blocks.insertBlock({ id: "to", type: "paragraph" });

    expect(model.blocks.getBlocks().map((block) => block.id)).toEqual(["from", "to"]);
    doc.destroy();
  });

  it("applies portable property patches atomically in batch order", () => {
    const doc = new YjsDoc("property-patches");
    const model = new DocumentModelImpl(doc);
    model.blocks.insertBlock({
      id: "target",
      type: "paragraph",
      props: { keep: true, remove: "me" },
    });

    model.blocks.updateBlocks([
      { id: "target", patch: { props: { count: 1, remove: undefined } } },
      { id: "target", patch: { props: { count: 2 } } },
    ]);
    expect(model.blocks.getBlockNode("target")?.props).toEqual({ keep: true, count: 2 });

    expect(() =>
      model.blocks.updateBlocks([
        { id: "target", patch: { props: { keep: false } } },
        { id: "target", patch: { props: { invalid: 1n } } },
      ]),
    ).toThrow("block.props.invalid");
    expect(model.blocks.getBlockNode("target")?.props).toEqual({ keep: true, count: 2 });
    doc.destroy();
  });

  it("merges concurrent property, plugin namespace, and text operations", () => {
    const docA = new YjsDoc("canonical-a");
    const docB = new YjsDoc("canonical-b");
    const modelA = new DocumentModelImpl(docA);
    const modelB = new DocumentModelImpl(docB);

    modelA.blocks.insertBlock({
      id: "image",
      type: "image",
      content: "Hello",
      props: { url: "old.png", width: 300 },
    });
    Y.applyUpdate(docB.doc, Y.encodeStateAsUpdate(docA.doc));

    modelA.blocks.setBlockProp("image", "width", 600);
    modelA.blocks.setPluginData("image", "rivto.comments", { threadIds: ["thread-1"] });
    modelA.blocks.insertText("image", 5, " Alice");

    modelB.blocks.setBlockProp("image", "url", "new.png");
    modelB.blocks.setPluginData("image", "acme.review", { status: "approved" });
    modelB.blocks.insertText("image", 0, "Hi ");

    exchangeUpdates(docA, docB);

    expect(modelA.getSnapshot()).toEqual(modelB.getSnapshot());
    expect(modelA.blocks.getBlocks()[0].props).toEqual({ url: "new.png", width: 600 });
    expect(modelA.blocks.getBlocks()[0].pluginData).toEqual({
      "acme.review": { status: "approved" },
      "rivto.comments": { threadIds: ["thread-1"] },
    });
    expect(modelA.blocks.getBlocks()[0].content).toBe("Hi Hello Alice");

    docA.destroy();
    docB.destroy();
  });

  it("removes descendant blocks when deleting a block tree", () => {
    const doc = new YjsDoc("canonical-tree");
    const model = new DocumentModelImpl(doc);

    model.blocks.insertBlock({
      id: "parent",
      type: "group",
      children: [{ id: "child", type: "paragraph", content: "Nested" }],
    });
    model.blocks.insertBlock({ id: "target", type: "paragraph" });
    model.blocks.removeBlock("parent");

    expect(model.blocks.getBlocks().map((block) => block.id)).toEqual(["target"]);
    doc.destroy();
  });

  it("stores Markdown syntax as plain collaborative text", () => {
    const doc = new YjsDoc("canonical-rich-text");
    const model = new DocumentModelImpl(doc);
    model.blocks.insertBlock({
      id: "text",
      type: "paragraph",
      content: "**Bold** plain",
    });

    model.blocks.setBlockText("text", "**Bold!** plain");

    expect(model.blocks.getBlocks()[0].content).toBe("**Bold!** plain");
    doc.destroy();
  });

  it("requires native types and never changes them through patches", () => {
    const doc = new YjsDoc("canonical-types");
    const model = new DocumentModelImpl(doc);

    expect(() => model.blocks.insertBlock({ id: "missing" } as BlockInput)).toThrow(
      "Block type is required",
    );
    model.blocks.insertBlock({ id: "custom", type: "acme.chart" });
    model.blocks.updateBlock("custom", { type: "paragraph" } as unknown as BlockPatch);

    expect(model.blocks.getBlocks()[0].type).toBe("acme.chart");
    doc.destroy();
  });
});

it.each([false, true])(
  "releases model-owned managers after provider cleanup settles (failure: %s)",
  async (fails) => {
    const crdt = new YjsDoc("teardown-managers");
    const model = new DocumentModelImpl(crdt);
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    await crdt.attachProvider({
      id: "delayed-disconnect",
      connect: async () => {},
      disconnect: async () => {
        await pending;
        if (fails) {
          throw new Error("disconnect failed");
        }
      },
    });
    const blocks = model.blocks;
    const elements = model.elements;
    const pluginData = model.pluginData;
    const closing = model.destroy();
    expect(model.blocks).toBe(blocks);
    finish();
    if (fails) {
      await expect(closing).rejects.toThrow("disconnect failed");
    } else {
      await closing;
    }
    expect(() => model.blocks).toThrow("Document model is destroyed");
    expect(() => model.elements).toThrow("Document model is destroyed");
    expect(() => model.pluginData).toThrow("Document model is destroyed");
    expect(() => model.history).toThrow("Document model is destroyed");
    expect(() => blocks.getBlocks()).toThrow("Block manager is destroyed");
    expect(() => elements.getElementNodes()).toThrow("Element manager is destroyed");
    expect(() => pluginData.get("example")).toThrow("Plugin data manager is destroyed");
  },
);

it("detaches manager observers if CRDT destruction fails before stopping updates", async () => {
  const crdt = new YjsDoc("failed-crdt-teardown");
  const model = new DocumentModelImpl(crdt);
  const roots = crdt.getArray<string>("rivto.editor.roots");
  const elementRoots = crdt.getArray<string>("rivto.editor.rootElementIds");
  const destroy = jest.spyOn(crdt, "destroy").mockRejectedValueOnce(new Error("destroy failed"));
  try {
    await expect(model.destroy()).rejects.toThrow("destroy failed");
    expect(() => roots.insert(0, "missing-block")).not.toThrow();
    expect(() => elementRoots.insert(0, "missing-element")).not.toThrow();
  } finally {
    destroy.mockRestore();
    await crdt.destroy();
  }
});
