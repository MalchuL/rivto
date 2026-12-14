import { SideLayoutController } from "@chulane/rivto-page";
import { SideNodeStore } from "../src/editor-sides/side-node-store.ts";
import { YjsDoc } from "@chulane/crdt-doc";
import { DocumentModelImpl } from "@chulane/document-model";
import assert from "node:assert/strict";
import test from "node:test";
import {
  createCommentMessage,
  editCommentMessage,
  orderCommentMessages,
  readMessages,
} from "../src/extensions/comments/model/comment-messages.ts";
import {
  createCommentThread,
  readThreadData,
} from "../src/extensions/comments/model/comment-thread.ts";

test("creates a shared message map with the thread so concurrent first replies merge", async () => {
  const leftCrdt = new YjsDoc("comments-left");
  const rightCrdt = new YjsDoc("comments-right");
  const left = new DocumentModelImpl(leftCrdt);
  const right = new DocumentModelImpl(rightCrdt);
  const anchor = left.blocks.insertBlock({ type: "paragraph" });
  const store = new SideNodeStore(left);
  const peer = new SideNodeStore(right);
  const layout = new SideLayoutController({ store });
  const thread = createCommentThread(
    layout.addColumn({ id: "discussion", position: "right" }),
    anchor.id,
  );
  rightCrdt.applySnapshot(leftCrdt.getSnapshot());
  store.setData(thread, ["messages", "left"], { content: "Left" });
  peer.setData(thread, ["messages", "right"], { content: "Right" });
  const leftSnapshot = leftCrdt.getSnapshot();
  const rightSnapshot = rightCrdt.getSnapshot();
  leftCrdt.applySnapshot(rightSnapshot);
  rightCrdt.applySnapshot(leftSnapshot);
  assert.deepEqual(readThreadData(store.getNode(thread)?.data).messages, {
    left: { content: "Left" },
    right: { content: "Right" },
  });
  assert.deepEqual(peer.getNode(thread), store.getNode(thread));
  layout.destroy();
  await left.destroy();
  await right.destroy();
});

test("keeps the first comment and replies independent through edit and deletion", async () => {
  const document = new DocumentModelImpl(new YjsDoc("comment-history"));
  const store = new SideNodeStore(document);
  const layout = new SideLayoutController({ store });
  try {
    const anchor = document.blocks.insertBlock({ type: "paragraph" });
    const column = layout.addColumn({ id: "discussion", position: "right" });
    const threadId = createCommentThread(column, anchor.id);
    const args = { store, threadId, author: { id: "demo", name: "Demo" } };
    let rootId: string | undefined;
    assert.equal(createCommentMessage(args, "  "), false);
    assert.ok(
      createCommentMessage(
        {
          ...args,
          onFirstMessage: (id) => {
            store.setData(threadId, "rootMessageId", id);
            rootId = id;
          },
        },
        " Root ",
      ),
    );
    assert.ok(createCommentMessage(args, " Reply "));
    const read = () =>
      readMessages(readThreadData(store.getNode(threadId)?.data).messages, threadId);
    const [root, reply] = orderCommentMessages(read(), rootId);
    assert.equal(root.id, rootId);
    assert.deepEqual([root.content, reply.content], ["Root", "Reply"]);
    editCommentMessage(store, reply, " Edited ");
    assert.deepEqual(orderCommentMessages(read(), rootId), [root, { ...reply, content: "Edited" }]);
    store.deleteData(threadId, ["messages", reply.id]);
    assert.deepEqual(read(), [root]);
    document.history.clear();
    assert.ok(column.remove(threadId));
    assert.equal(store.getNode(threadId), undefined);
    assert.deepEqual(read(), []);
    document.history.undo();
    assert.deepEqual(read(), [root]);
    assert.equal(readThreadData(store.getNode(threadId)?.data).rootMessageId, rootId);
  } finally {
    layout.destroy();
    await document.destroy();
  }
});
