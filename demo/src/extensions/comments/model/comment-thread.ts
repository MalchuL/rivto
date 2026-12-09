/** Stores each comment thread and its independently collaborative message namespace. */
import type { DocumentModel } from "@chulane/document-model";
import type { EditorSide } from "@chulane/rivto-page";
import { createEditorSide } from "@chulane/rivto-react";
import { COMMENT_SIDE_TYPE } from "./constants.ts";
import { getCommentMessagesNamespace } from "./comment-messages.ts";

/** Anchor and storage operations needed to create a thread. */
interface CommentThreadCreator {
  /** Reads and writes side records and initializes the message map. */
  readonly pluginData: Pick<DocumentModel["pluginData"], "get" | "set" | "setField">;
  /** Groups thread and message-map creation in document history. */
  readonly history: Pick<DocumentModel["history"], "batchUpdates">;
  /** Checks block anchors. */
  readonly blocks: Pick<DocumentModel["blocks"], "hasBlock">;
  /** Checks canvas element anchors. */
  readonly elements: Pick<DocumentModel["elements"], "hasElement">;
}

/**
 * Creates a thread and its shared message map as one history operation.
 *
 * The thread is placed on the right and reserves vertical space in page views.
 * The caller retains ownership of the document.
 *
 * @param document - Document owning the anchor and comments.
 * @param anchorId - Existing block or element ID.
 * @param anchorType - Family of the anchored object.
 * @returns The newly persisted thread record.
 * @throws If the anchor does not exist or plugin data cannot be stored.
 */
export function createCommentThread(
  document: CommentThreadCreator,
  anchorId: string,
  anchorType: EditorSide["anchorType"],
): EditorSide {
  return document.history.batchUpdates(() => {
    const thread = createEditorSide(document, {
      anchorId,
      anchorType,
      type: COMMENT_SIDE_TYPE,
      data: { resolved: false },
    });
    // Materialize this map with the thread so concurrent first replies merge.
    document.pluginData.setField(getCommentMessagesNamespace(thread.id), "created", true);
    return thread;
  });
}

/** Removes a thread's message namespace through document history. */
interface CommentThreadDeleter {
  /** Deletes the thread's message namespace. */
  readonly pluginData: Pick<DocumentModel["pluginData"], "delete">;
  /** Groups thread and message removal in document history. */
  readonly history: Pick<DocumentModel["history"], "batchUpdates">;
}

/**
 * Removes a thread and its message namespace in one history operation.
 *
 * @param document - Document owning the messages and history.
 * @param messagesNamespace - Thread-specific message namespace.
 * @param remove - Deletes the thread's editor-side record.
 * @returns Deletes the thread and its messages.
 */
export function deleteCommentThread(
  document: CommentThreadDeleter,
  messagesNamespace: string,
  remove: () => boolean,
): void {
  document.history.batchUpdates(() => {
    document.pluginData.delete(messagesNamespace);
    remove();
  });
}

/** Persistent thread state, separate from its independently stored messages. */
type CommentThreadData = {
  /** Whether replies and editing are disabled. */
  readonly resolved: boolean;
  /** Stable first-message identity, omitted before the first submission. */
  readonly rootMessageId?: string;
};

/**
 * Reads supported thread state without trusting plugin data.
 *
 * @param side - Current detached editor-side record.
 * @returns Resolution and optional root identity, defaulting to an open thread.
 */
export function readThreadData(side: EditorSide): CommentThreadData {
  if (!side.data || typeof side.data !== "object") {
    return { resolved: false };
  }
  const data = side.data;
  return {
    resolved: "resolved" in data && data.resolved === true,
    ...("rootMessageId" in data && typeof data.rootMessageId === "string"
      ? { rootMessageId: data.rootMessageId }
      : {}),
  };
}
