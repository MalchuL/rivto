/** Reads and mutates independently collaborative message fields in document history. */
import type { DocumentSideNodeStore } from "@chulane/rivto-react";
import type { CommentAuthor, CommentMessage } from "./types";

/** Writes one message through the owning document's history. */
type CommentMessageWriter = Pick<DocumentSideNodeStore, "setData"> & {
  readonly history: Pick<DocumentSideNodeStore["history"], "batchUpdates">;
};

/**
 * Moves the identified root ahead of replies while preserving reply ordering.
 *
 * @param messages - Messages ordered by creation time and ID.
 * @param rootId - Persisted root identity, if one has been submitted.
 * @returns Root-first messages, or the supplied order when the root is missing.
 */
export function orderCommentMessages(
  messages: readonly CommentMessage[],
  rootId?: string,
): readonly CommentMessage[] {
  const root = messages.find((message) => message.id === rootId);
  return root ? [root, ...messages.filter((message) => message.id !== rootId)] : messages;
}

/** Thread identity and persistence used to create its first message or a reply. */
type CreateCommentMessageArgs = {
  /** Optional author copied onto the submitted message. */
  readonly author?: CommentAuthor;
  /** Adapter writing a single message into the thread's shared map. */
  readonly store: CommentMessageWriter;
  /** Editor-side identity of the thread. */
  readonly threadId: string;
  /**
   * Records the first message as the root of this thread. Omit for a reply.
   *
   * @param id - Identity of the message being created.
   * @returns Updates the thread's root identity.
   */
  readonly onFirstMessage?: (id: string) => void;
};

/**
 * Stores nonempty text in a new collaborative message field.
 *
 * @param args - Thread persistence, first-message callback, and optional author.
 * @param text - Untrimmed composer content.
 * @returns False for whitespace alone. Otherwise submits the message and optional root ID
 * in one history batch and returns true even if the thread disappeared before the write.
 * @throws If ID generation, persistence or the first-message callback fails.
 */
export function createCommentMessage(args: CreateCommentMessageArgs, text: string): boolean {
  const content = text.trim();
  if (!content) {
    return false;
  }
  const { store, threadId, author, onFirstMessage } = args;
  const message: CommentMessage = {
    id: crypto.randomUUID(),
    threadId,
    content,
    createdAt: Date.now(),
    ...(author ? { author } : {}),
  };
  store.history.batchUpdates(() => {
    store.setData(threadId, ["messages", message.id], message);
    onFirstMessage?.(message.id);
  });
  return true;
}

/**
 * Copies supported fields from one detached record belonging to the displayed thread.
 *
 * @param value - Untrusted entry in the collaborative message map.
 * @param threadId - Expected owner of the record.
 * @returns A detached message or undefined for malformed records, authors or another thread.
 */
function readCommentMessage(value: unknown, threadId: string): CommentMessage | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }

  if (
    !("id" in value) ||
    typeof value.id !== "string" ||
    !("threadId" in value) ||
    value.threadId !== threadId ||
    !("content" in value) ||
    typeof value.content !== "string" ||
    !("createdAt" in value) ||
    typeof value.createdAt !== "number"
  ) {
    return undefined;
  }
  let author: CommentAuthor | undefined;
  if ("author" in value && value.author !== undefined) {
    const candidate = value.author;
    if (
      !candidate ||
      typeof candidate !== "object" ||
      !("id" in candidate) ||
      typeof candidate.id !== "string" ||
      !("name" in candidate) ||
      typeof candidate.name !== "string"
    ) {
      return undefined;
    }
    author = { id: candidate.id, name: candidate.name };
  }
  return {
    id: value.id,
    threadId,
    content: value.content,
    createdAt: value.createdAt,
    ...(author ? { author } : {}),
  };
}

/**
 * Reads structurally valid messages for a thread from the detached message map.
 *
 * @param records - Detached fields of this node's message map.
 * @param threadId - Editor-side identity to select.
 * @returns Messages ordered by creation time and stable ID.
 */
export function readMessages(records: unknown, threadId: string): CommentMessage[] {
  if (!records || typeof records !== "object" || Array.isArray(records)) {
    return [];
  }
  return Object.values(records)
    .map((value) => readCommentMessage(value, threadId))
    .filter((message) => message !== undefined)
    .sort((left, right) => left.createdAt - right.createdAt || left.id.localeCompare(right.id));
}

/**
 * Replaces the content of one existing message, preserving its identity and author.
 *
 * @param store - Adapter writing one message field through its document's history.
 * @param message - Detached message being edited.
 * @param text - Replacement content, trimmed before persistence.
 * @returns Completes the edit as one history operation while the thread still exists.
 * @throws If the document rejects the message field or its value.
 */
export function editCommentMessage(
  store: Pick<DocumentSideNodeStore, "setData">,
  message: CommentMessage,
  text: string,
): void {
  store.setData(message.threadId, ["messages", message.id], {
    ...message,
    content: text.trim(),
  });
}
