/** Stores each comment thread and its independently collaborative message fields. */
import type { SideColumn } from "@chulane/rivto-page";
import { COMMENT_SIDE_TYPE } from "./constants.ts";

/**
 * Creates a thread and its shared message map as one history operation.
 *
 * The host chooses the column and reserves vertical space for the thread.
 * Materializing the map with the thread lets concurrent first replies merge.
 *
 * @param column - Discussion column in the invoking Page.
 * @param blockAnchorId - ID of the existing block receiving the thread.
 * @returns The unique identity of the newly persisted thread.
 * @throws If the column is detached or the document rejects the insert.
 */
export function createCommentThread(
  column: Pick<SideColumn, "append">,
  blockAnchorId: string,
): string {
  return column.append(blockAnchorId, {
    type: COMMENT_SIDE_TYPE,
    data: { resolved: false, messages: {} },
  });
}

/** Persistent thread state including a map of independently stored messages. */
export type CommentThreadData = {
  /** Whether replies and editing are disabled. */
  readonly resolved: boolean;
  /** Stable first-message identity, omitted before the first submission. */
  readonly rootMessageId?: string;
  /** Detached message fields checked individually before rendering. */
  readonly messages?: unknown;
};

/**
 * Reads supported thread state without trusting plugin data.
 *
 * @param data - Current detached thread data from the column node.
 * @returns Resolution and optional root identity, defaulting to an open thread.
 */
export function readThreadData(data: unknown): CommentThreadData {
  if (!data || typeof data !== "object") {
    return { resolved: false };
  }
  return {
    messages: "messages" in data ? data.messages : undefined,
    resolved: "resolved" in data && data.resolved === true,
    ...("rootMessageId" in data && typeof data.rootMessageId === "string"
      ? { rootMessageId: data.rootMessageId }
      : {}),
  };
}
