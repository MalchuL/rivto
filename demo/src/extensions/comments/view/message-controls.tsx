/** Owns local drafts for the comment composer and editable message controls. */
import { useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import type { CommentMessage } from "../model/types";

/** Props for a single editable comment message. */
type CommentMessageViewProps = {
  /**
   * Commits the replacement text through the owning thread's history.
   *
   * @param text - Untrimmed replacement content.
   * @returns Updates the independently stored message.
   */
  readonly onSave: (text: string) => void;
  /** Current detached message. */
  readonly message: CommentMessage;
  /** Resolved threads do not allow editing. */
  readonly resolved: boolean;
  /**
   * Removes the message, or the thread when it is the first message.
   *
   * @returns Completes the corresponding document mutation.
   */
  readonly onDelete: () => void;
};

/**
 * Displays and edits one independently collaborative message.
 *
 * @param props - Message, resolution state, and document mutation callbacks.
 * @param props.onSave - Persists the replacement content through the owning thread.
 * @param props.message - Current detached message.
 * @param props.resolved - Whether editing is disabled.
 * @param props.onDelete - Removes the message or its thread.
 * @returns Message content with edit and delete controls.
 */
export function CommentMessageView({
  onSave,
  message,
  resolved,
  onDelete,
}: CommentMessageViewProps) {
  const [editing, setEditing] = useState(false);
  return (
    <div className="rivto-comment-message" data-comment-message-id={message.id}>
      {message.author && <strong>{message.author.name}</strong>}
      {editing ? (
        <CommentMessageEditor onSave={onSave} message={message} onClose={() => setEditing(false)} />
      ) : (
        <>
          <p>{message.content}</p>
          <div className="rivto-comment-message-actions">
            {!resolved && (
              <button type="button" aria-label="Edit" title="Edit" onClick={() => setEditing(true)}>
                <Pencil size={14} aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              aria-label="Delete message"
              title="Delete message"
              onClick={onDelete}
            >
              <Trash2 size={14} aria-hidden="true" />
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/** Inputs for editing an existing message. */
type CommentMessageEditorProps = {
  /**
   * Commits the replacement text through the owning thread's history.
   *
   * @param text - Untrimmed replacement content.
   * @returns Updates the independently stored message.
   */
  readonly onSave: (text: string) => void;
  /** Message whose content is being edited. */
  readonly message: CommentMessage;
  /**
   * Closes this editor after save or cancellation.
   *
   * @returns Restores the message display.
   */
  readonly onClose: () => void;
};

/**
 * Edits one message and saves its replacement text through document history.
 *
 * @param props - Message, persistence callback, and editor-close callback.
 * @param props.onSave - Commits the edited text before closing the editor.
 * @param props.message - Detached message being edited.
 * @param props.onClose - Closes the editor after save or cancellation.
 * @returns A text editor with save and cancel controls.
 */
function CommentMessageEditor({ onSave, message, onClose }: CommentMessageEditorProps) {
  const [draft, setDraft] = useState(message.content);
  /**
   * Saves the replacement text and closes the editor.
   *
   * @returns Replaces the message's content through document history.
   * @throws If the document rejects the edit, leaving the current draft open.
   */
  function save() {
    onSave(draft);
    onClose();
  }
  return (
    <>
      <textarea
        aria-label="Edit comment"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
      />
      <button type="button" disabled={!draft.trim()} onClick={save}>
        Save
      </button>
      <button type="button" onClick={onClose}>
        Cancel
      </button>
    </>
  );
}

/** Input and submission state for the thread's composer. */
type CommentComposerProps = {
  /** Whether the form creates a reply rather than the first message. */
  readonly hasMessages: boolean;
  /**
   * Submits the draft to the thread in its owning document.
   *
   * @param text - Untrimmed draft content.
   * @returns Whether nonempty text was persisted and the form can clear.
   */
  readonly onSubmit: (text: string) => boolean;
};

/**
 * Creates a new independent message for a thread and clears its draft after success.
 *
 * @param props - Reply state and persistence callback for the thread.
 * @param props.hasMessages - Whether the form labels the message as a reply.
 * @param props.onSubmit - Submits the text with the thread identity and optional author.
 * @returns A text composer that clears after a successful submission.
 */
export function CommentComposer({ hasMessages, onSubmit }: CommentComposerProps) {
  const [text, setText] = useState("");
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (onSubmit(text)) {
          setText("");
        }
      }}
    >
      <textarea
        aria-label={hasMessages ? "Reply to comment" : "New comment"}
        placeholder={hasMessages ? "Write a reply..." : "Write a comment..."}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <button type="submit" disabled={!text.trim()}>
        {hasMessages ? "Reply" : "Comment"}
      </button>
    </form>
  );
}
