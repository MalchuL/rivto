/** Verifies the demo thread and message model against shared documents and history. */
import { SideLayoutController } from "@chulane/rivto-page";
import { DocumentSideNodeStore } from "@chulane/rivto-react";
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

test("filters malformed and foreign messages before ordering replies and promoting the root", () => {
  const reply = { id: "a", threadId: "thread", createdAt: 1, content: "Reply" };
  const sibling = { ...reply, id: "b" };
  const root = { ...reply, id: "root", createdAt: 2, author: { id: "user", name: "User" } };
  const messages = readMessages(
    {
      root,
      sibling,
      reply,
      invalidAuthor: { ...reply, author: { id: "user" } },
      invalidTime: { ...reply, createdAt: "yesterday" },
      foreign: { ...reply, threadId: "other" },
      removed: null,
    },
    "thread",
  );
  assert.deepEqual(messages, [reply, sibling, root]);
  assert.deepEqual(orderCommentMessages(messages, root.id), [root, reply, sibling]);
  assert.equal(orderCommentMessages(messages, "missing"), messages);
});

test("creates a shared message map with the thread so concurrent first replies merge", async () => {
  const leftCrdt = new YjsDoc("comments-left");
  const rightCrdt = new YjsDoc("comments-right");
  const left = new DocumentModelImpl(leftCrdt);
  const right = new DocumentModelImpl(rightCrdt);
  const anchor = left.blocks.insertBlock({ type: "paragraph" });
  const store = new DocumentSideNodeStore(left);
  const peer = new DocumentSideNodeStore(right);
  const layout = new SideLayoutController({ store });
  layout.addColumn({ id: "right" });
  const thread = createCommentThread(layout, anchor.id);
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
  const store = new DocumentSideNodeStore(document);
  const layout = new SideLayoutController({ store });
  try {
    const anchor = document.blocks.insertBlock({ type: "paragraph" });
    layout.addColumn({ id: "right" });
    const threadId = createCommentThread(layout, anchor.id);
    const args = { store, threadId, author: { id: "demo", name: "Demo" } };
    let rootId: string | undefined;
    assert.equal(createCommentMessage(args, "  "), false);
    /**
     * Records the first message in both the document and the test fixture.
     *
     * @param id - Generated ID of the new root message.
     * @returns Captures the expected root for later edit and undo assertions.
     */
    const onFirstMessage = (id: string) => {
      store.setData(threadId, "rootMessageId", id);
      rootId = id;
    };
    assert.ok(createCommentMessage({ ...args, onFirstMessage }, " Root "));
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
    assert.ok(layout.remove(threadId));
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
