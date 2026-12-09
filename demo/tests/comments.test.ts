import { deleteEditorSide, getEditorSide } from "@chulane/rivto-react";
import { YjsDoc } from "@chulane/crdt-doc";
import { DocumentModelImpl } from "@chulane/document-model";
import assert from "node:assert/strict";
import test from "node:test";
import {
  createCommentMessage,
  editCommentMessage,
  deleteCommentReply,
  orderCommentMessages,
  readMessages,
} from "../src/extensions/comments/model/comment-messages.ts";
import {
  createCommentThread,
  deleteCommentThread,
} from "../src/extensions/comments/model/comment-thread.ts";

test("creates a shared message map with the thread so concurrent first replies merge", async () => {
  const leftCrdt = new YjsDoc("comments-left");
  const rightCrdt = new YjsDoc("comments-right");
  const left = new DocumentModelImpl(leftCrdt);
  const right = new DocumentModelImpl(rightCrdt);
  const anchor = left.blocks.insertBlock({ type: "paragraph" });
  const thread = createCommentThread(left, anchor.id, "block");
  const messagesNamespace = `rivto.comment-messages.${thread.id}`;
  rightCrdt.applySnapshot(leftCrdt.getSnapshot());
  left.pluginData.setField(messagesNamespace, "left", { content: "Left" });
  right.pluginData.setField(messagesNamespace, "right", { content: "Right" });
  const leftSnapshot = leftCrdt.getSnapshot();
  const rightSnapshot = rightCrdt.getSnapshot();
  leftCrdt.applySnapshot(rightSnapshot);
  rightCrdt.applySnapshot(leftSnapshot);
  assert.deepEqual(left.pluginData.get(messagesNamespace), {
    created: true,
    left: { content: "Left" },
    right: { content: "Right" },
  });
  assert.deepEqual(right.pluginData.get(messagesNamespace), left.pluginData.get(messagesNamespace));
  await left.destroy();
  await right.destroy();
});

test("keeps the first comment and replies independent through edit and deletion", async () => {
  const document = new DocumentModelImpl(new YjsDoc("comment-history"));
  try {
    const anchor = document.blocks.insertBlock({ type: "paragraph" });
    const thread = createCommentThread(document, anchor.id, "block");
    const messagesNamespace = `rivto.comment-messages.${thread.id}`;
    const args = { document, threadId: thread.id, author: { id: "demo", name: "Demo" } };
    let rootId: string | undefined;
    assert.equal(createCommentMessage(args, "  "), false);
    assert.ok(
      createCommentMessage(
        {
          ...args,
          onFirstMessage: (id) => {
            rootId = id;
          },
        },
        " Root ",
      ),
    );
    assert.ok(createCommentMessage(args, " Reply "));
    const read = () =>
      readMessages(JSON.stringify(document.pluginData.get(messagesNamespace)), thread.id);
    const [root, reply] = orderCommentMessages(read(), rootId);
    assert.equal(root.id, rootId);
    assert.deepEqual([root.content, reply.content], ["Root", "Reply"]);
    editCommentMessage(document, messagesNamespace, reply, " Edited ");
    assert.deepEqual(orderCommentMessages(read(), rootId), [root, { ...reply, content: "Edited" }]);
    deleteCommentReply(document, messagesNamespace, reply.id);
    assert.deepEqual(read(), [root]);
    deleteCommentThread(document, messagesNamespace, () => deleteEditorSide(document, thread.id));
    assert.equal(document.pluginData.get(messagesNamespace), undefined);
    assert.equal(getEditorSide(document, thread.id), undefined);
  } finally {
    await document.destroy();
  }
});
