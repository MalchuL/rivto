/** Renders a Page or canvas thread, binding its controls to the invoking document. */
import { useCallback, useMemo, useSyncExternalStore } from "react";
import type { DocumentModel } from "@chulane/document-model";
import type { EditorSideRendererProps } from "@chulane/rivto-page";
import { useReactPanel } from "@chulane/rivto-react";
import { Check, MessageSquare, RotateCcw, Trash2 } from "lucide-react";
import { deleteCommentThread, readThreadData } from "../model/comment-thread";
import {
  createCommentMessage,
  deleteCommentReply,
  editCommentMessage,
  getCommentMessagesNamespace,
  orderCommentMessages,
  readMessages,
} from "../model/comment-messages";
import { CommentComposer, CommentMessageView } from "./message-controls";
import type { CommentAuthor, CommentMessage } from "../model/types";

/** Reads a thread's messages and observes document changes. */
interface CommentMessageReader {
  /** Reads one detached message namespace. */
  readonly pluginData: Pick<DocumentModel["pluginData"], "get">;
  /**
   * Observes document changes while this reader is mounted.
   *
   * @param listener - Callback invoked after document data changes.
   * @returns Disposer removing this listener.
   */
  readonly subscribe: DocumentModel["subscribe"];
}

/** Props for a comment editor-side component. */
type CommentThreadProps = EditorSideRendererProps & {
  /** Optional identity copied to new messages. */
  readonly author?: CommentAuthor;
};

/**
 * Shows one thread and edits its independent message records.
 *
 * The thread displays the stored root first and replies by creation time and ID. Deleting
 * the first displayed message removes the thread and its whole message namespace in one
 * history operation. Deleting another message removes just that reply's field.
 *
 * @param props - Editor-side operations and optional author.
 * @param props.side - Persisted thread anchor and state.
 * @param props.update - Replaces the thread state.
 * @param props.remove - Removes the thread record.
 * @param props.author - Identity copied onto new messages.
 * @returns A thread with message, reply, resolve, and delete controls.
 */
export function CommentThread({ side, update, remove, author }: CommentThreadProps) {
  const { editor } = useReactPanel();
  const document = editor.getDocument();
  const messagesNamespace = getCommentMessagesNamespace(side.id);
  const thread = readThreadData(side);
  const messages = useCommentMessages(document, messagesNamespace, side.id);
  const ordered = orderCommentMessages(messages, thread.rootMessageId);
  const resolved = thread.resolved;
  const onFirstMessage = messages.length
    ? undefined
    : (id: string) => update({ ...thread, rootMessageId: id });

  const deleteThread = () => deleteCommentThread(document, messagesNamespace, remove);

  return (
    <section
      className="rivto-comment"
      data-comment-thread-id={side.id}
      data-comment-resolved={resolved}
      aria-label="Comment thread"
    >
      <CommentHeader
        resolved={resolved}
        onToggle={() => update({ ...thread, resolved: !resolved })}
        onDelete={deleteThread}
      />
      {ordered.map((message, index) => (
        <CommentMessageView
          key={message.id}
          message={message}
          resolved={resolved}
          onSave={(text) => editCommentMessage(document, messagesNamespace, message, text)}
          onDelete={
            index === 0
              ? deleteThread
              : () => deleteCommentReply(document, messagesNamespace, message.id)
          }
        />
      ))}
      {!resolved && (
        <CommentComposer
          hasMessages={messages.length > 0}
          onSubmit={(text) =>
            createCommentMessage({ document, threadId: side.id, author, onFirstMessage }, text)
          }
        />
      )}
    </section>
  );
}

/** Actions and state shown in a comment thread's header. */
type CommentHeaderProps = {
  /** Whether the thread is resolved. */
  readonly resolved: boolean;
  /**
   * Toggles the thread's resolved state.
   *
   * @returns Completes the state update.
   */
  readonly onToggle: () => void;
  /**
   * Deletes the thread and its messages.
   *
   * @returns Completes thread deletion.
   */
  readonly onDelete: () => void;
};

/**
 * Shows the thread state and its resolve and delete actions.
 *
 * @param props - Current state and thread actions.
 * @param props.resolved - Whether the thread is resolved.
 * @param props.onToggle - Toggles the resolved state.
 * @param props.onDelete - Deletes the thread.
 * @returns A compact header with labeled icon controls.
 */
function CommentHeader({ resolved, onToggle, onDelete }: CommentHeaderProps) {
  const toggleLabel = resolved ? "Reopen" : "Resolve";
  const ToggleIcon = resolved ? RotateCcw : Check;
  return (
    <header className="rivto-comment-actions">
      <strong>
        <MessageSquare size={14} aria-hidden="true" /> {resolved ? "Resolved" : "Comment"}
      </strong>
      <button type="button" aria-label={toggleLabel} title={toggleLabel} onClick={onToggle}>
        <ToggleIcon size={15} aria-hidden="true" />
      </button>
      <button type="button" aria-label="Delete thread" title="Delete thread" onClick={onDelete}>
        <Trash2 size={15} aria-hidden="true" />
      </button>
    </header>
  );
}

/**
 * Subscribes to one thread's independently stored messages.
 *
 * @param document - Borrowed document containing the message namespace.
 * @param messagesNamespace - Thread-specific plugin namespace.
 * @param threadId - Thread identity used to validate stored messages.
 * @returns Current detached messages in creation order.
 */
function useCommentMessages(
  document: CommentMessageReader,
  messagesNamespace: string,
  threadId: string,
): CommentMessage[] {
  const subscribe = useCallback((listener: () => void) => document.subscribe(listener), [document]);
  const getSnapshot = useCallback(
    () => JSON.stringify(document.pluginData.get(messagesNamespace) ?? {}),
    [document, messagesNamespace],
  );
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return useMemo(() => readMessages(snapshot, threadId), [snapshot, threadId]);
}
