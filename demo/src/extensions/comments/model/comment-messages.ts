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
 * @returns Whether a nonempty message was created.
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
    .flatMap((value) => {
      if (!value || typeof value !== "object" || Array.isArray(value)) {
        return [];
      }
      const message = value as Record<string, unknown>;
      if (
        typeof message.id !== "string" ||
        message.threadId !== threadId ||
        typeof message.content !== "string" ||
        typeof message.createdAt !== "number"
      ) {
        return [];
      }
      let author: CommentAuthor | undefined;
      if (message.author !== undefined) {
        const value = message.author;
        if (
          !value ||
          typeof value !== "object" ||
          !("id" in value) ||
          typeof value.id !== "string" ||
          !("name" in value) ||
          typeof value.name !== "string"
        ) {
          return [];
        }
        author = { id: value.id, name: value.name };
      }
      return [
        {
          id: message.id,
          threadId,
          content: message.content,
          createdAt: message.createdAt,
          ...(author ? { author } : {}),
        },
      ];
    })
    .sort((left, right) => left.createdAt - right.createdAt || left.id.localeCompare(right.id));
}

/**
 * Replaces the content of one existing message, preserving its identity and author.
 *
 * @param store - Adapter writing one message field through its document's history.
 * @param message - Detached message being edited.
 * @param text - Replacement content, trimmed before persistence.
 * @returns Completes the edit as one history operation.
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
