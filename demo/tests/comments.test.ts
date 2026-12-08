import { YjsDoc } from "@chulane/crdt-doc";
import { DocumentModelImpl } from "@chulane/document-model";
import assert from "node:assert/strict";
import test from "node:test";
import { createCommentThread } from "../src/extensions/comments/comment-thread.ts";

test("creates a shared message map with the thread so concurrent first replies merge", async () => {
  const leftCrdt = new YjsDoc("comments-left");
  const rightCrdt = new YjsDoc("comments-right");
  const left = new DocumentModelImpl(leftCrdt);
  const right = new DocumentModelImpl(rightCrdt);
  const anchor = left.blocks.insertBlock({ type: "paragraph" });
  const thread = createCommentThread(left, anchor.id, "block");
  const namespace = `rivto.comment-messages.${thread.id}`;
  rightCrdt.applySnapshot(leftCrdt.getSnapshot());
  left.pluginData.setField(namespace, "left", { content: "Left" });
  right.pluginData.setField(namespace, "right", { content: "Right" });
  const leftSnapshot = leftCrdt.getSnapshot();
  const rightSnapshot = rightCrdt.getSnapshot();
  leftCrdt.applySnapshot(rightSnapshot);
  rightCrdt.applySnapshot(leftSnapshot);
  assert.deepEqual(left.pluginData.get(namespace), {
    created: true,
    left: { content: "Left" },
    right: { content: "Right" },
  });
  assert.deepEqual(right.pluginData.get(namespace), left.pluginData.get(namespace));
  await left.destroy();
  await right.destroy();
});
