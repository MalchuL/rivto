/** Renders a Page comment thread, binding its controls to the invoking document. */
import { useSideNode } from "@chulane/rivto-page";
import { getDemoSideStore } from "../../../editor-sides/side-columns";
import { useReactPanel } from "@chulane/rivto-react";
import { Check, MessageSquare, RotateCcw, Trash2 } from "lucide-react";
import { type CommentThreadData, readThreadData } from "../model/comment-thread";
import {
  createCommentMessage,
  editCommentMessage,
  orderCommentMessages,
  readMessages,
} from "../model/comment-messages";
import { CommentComposer, CommentMessageView } from "./message-controls";
import type { CommentAuthor } from "../model/types";

/** Props for a comment editor-side component. */
type CommentThreadProps = {
  /** Stable node in the shared discussion column. */
  readonly id: string;
  /** Optional identity copied to new messages. */
  readonly author?: CommentAuthor;
};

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
 * @returns A thread with message, reply, resolve, and delete controls.
 */
export function CommentThread({ id, author }: CommentThreadProps) {
  const { editor } = useReactPanel();
  const { node, operations } = useSideNode<CommentThreadData>(id);
  if (!node) {
    return null;
  }
  const store = getDemoSideStore(editor);
  const thread = readThreadData(node.data);
  const messages = readMessages(thread.messages, id);
  const ordered = orderCommentMessages(messages, thread.rootMessageId);
  const resolved = thread.resolved;
  const onFirstMessage = messages.length
    ? undefined
    : (messageId: string) => operations.setData("rootMessageId", messageId);

  return (
    <section
      className="rivto-comment"
      data-comment-thread-id={id}
      data-comment-resolved={resolved}
      aria-label="Comment thread"
    >
      <CommentHeader
        resolved={resolved}
        onToggle={() => operations.setData("resolved", !resolved)}
        onDelete={operations.remove}
      />
      {ordered.map((message, index) => (
        <CommentMessageView
          key={message.id}
          message={message}
          resolved={resolved}
          onSave={(text) => editCommentMessage(store, message, text)}
          onDelete={
            index === 0 ? operations.remove : () => store.deleteData(id, ["messages", message.id])
          }
        />
      ))}
      {!resolved && (
        <CommentComposer
          hasMessages={messages.length > 0}
          onSubmit={(text) =>
            createCommentMessage({ store, threadId: id, author, onFirstMessage }, text)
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
