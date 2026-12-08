/** Stores each comment thread and its independently collaborative message namespace. */
import type { DocumentModel } from "@chulane/document-model";
import type { EditorSide } from "@chulane/rivto-page";
import { createEditorSide } from "@chulane/rivto-react";

/** Persisted editor-side type for a comment thread. */
export const COMMENT_SIDE_TYPE = "comment";
/** Prefix for thread-specific namespaces whose fields hold comment messages. */
export const COMMENT_MESSAGES_PLUGIN_ID = "rivto.comment-messages.";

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
    document.pluginData.setField(`${COMMENT_MESSAGES_PLUGIN_ID}${thread.id}`, "created", true);
    return thread;
  });
}
