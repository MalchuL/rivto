/** Renders a Page comment thread, binding its controls to the invoking document. */
import { useSideNode } from "@chulane/rivto-page";
import { useMemo } from "react";
import { DocumentSideNodeStore, useReactPanel } from "@chulane/rivto-react";
import { Check, MessageSquare, RotateCcw, Trash2 } from "lucide-react";
import { type CommentThreadData, readThreadData } from "../model/comment-thread";
import {
  createCommentMessage,
  editCommentMessage,
  orderCommentMessages,
  readMessages,
} from "../model/comment-messages";
import { CommentComposer, CommentMessageView } from "./message-controls";
import type { CommentAuthor, CommentMessage } from "../model/types";

/** Props for a comment editor-side component. */
type CommentThreadProps = {
  /** Stable node in the shared discussion column. */
  readonly id: string;
  /** Optional identity copied to new messages. */
  readonly author?: CommentAuthor;
};

/**
 * Binds the registered side node to the demo's thread and message commands.
 *
 * @param id - Stable side node ID of the rendered thread.
 * @param author - Identity to copy onto newly submitted messages.
 * @returns Ordered messages and edits for this thread, or null after removal.
 * @throws Outside its registered side node or editor panel.
 */
function useCommentThread(id: string, author?: CommentAuthor) {
  const { editor } = useReactPanel();
  // Page operations address top-level fields. The document adapter also addresses
  // individual messages, so editing one reply preserves concurrent changes to others.
  const store = useMemo(() => new DocumentSideNodeStore(editor.getDocument()), [editor]);
  const { node, operations } = useSideNode<CommentThreadData>(id);
  if (!node) {
    return null;
  }
  const thread = readThreadData(node.data);
  const messages = readMessages(thread.messages, id);
  const ordered = orderCommentMessages(messages, thread.rootMessageId);
  const resolved = thread.resolved;
  const onFirstMessage = messages.length
    ? undefined
    : (messageId: string) => operations.setData("rootMessageId", messageId);

  const toggle = () => operations.setData("resolved", !resolved);
  const edit = (message: CommentMessage, text: string) => editCommentMessage(store, message, text);
  const removeReply = (messageId: string) => store.deleteData(id, ["messages", messageId]);
  const submit = (text: string) =>
    createCommentMessage({ store, threadId: id, author, onFirstMessage }, text);
  return {
    messages: ordered,
    resolved,
    toggle,
    edit,
    removeReply,
    submit,
    remove: operations.remove,
  };
}

/**
 * Shows one thread and edits its independent message records.
 *
 * The thread displays the stored root first and replies by creation time and ID. Deleting
 * the first displayed message removes the thread and its whole message map in one
 * history operation. Deleting another message removes just that reply's field.
 *
 * @param props - Identity supplied by the discussion column and optional author.
 * @param props.id - Persisted thread identity for subscribing to its data and editing messages.
 * @param props.author - Identity copied onto new messages.
 * @returns A thread with message, reply, resolve, and delete controls, or null after removal.
 * @throws Outside the matching registered side node or editor panel.
 */
export function CommentThread({ id, author }: CommentThreadProps) {
  const thread = useCommentThread(id, author);
  if (!thread) {
    return null;
  }
  const { messages, resolved } = thread;
  return (
    <section
      className="rivto-comment"
      data-comment-thread-id={id}
      data-comment-resolved={resolved}
      aria-label="Comment thread"
    >
      <CommentHeader resolved={resolved} onToggle={thread.toggle} onDelete={thread.remove} />
      {messages.map((message, index) => (
        <CommentMessageView
          key={message.id}
          message={message}
          resolved={resolved}
          onSave={(text) => thread.edit(message, text)}
          onDelete={index === 0 ? thread.remove : () => thread.removeReply(message.id)}
        />
      ))}
      {!resolved && <CommentComposer hasMessages={messages.length > 0} onSubmit={thread.submit} />}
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
   * @returns Writes the new resolution state without replacing the message map.
   */
  readonly onToggle: () => void;
  /**
   * Deletes the thread and its messages.
   *
   * @returns Removes the side record and its message map from the owning document.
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
