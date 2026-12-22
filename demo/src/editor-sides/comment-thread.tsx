/** Panel-local discussion cards for the side column playground. */
import { Check, MessageSquare, Pencil, RotateCcw, Send, Trash2 } from "lucide-react";
import { type SideCardProps, useCardField } from "./side-card";

type Draft = { draft: string };

/** Stable identity keeps a reply's editor mounted when another reply disappears. */
type Message = { id: string; author: string; text: string; edit?: Draft };

type Thread = Draft & { messages: Message[]; resolved: boolean };

/** The same form submits new messages and edits without sharing draft state. */
type ComposerProps = {
  label: string;
  buffer: Draft;
  /**
   * Commits a nonempty message to this thread.
   *
   * @param text - Trimmed text from the current input.
   * @returns Adds a message or replaces the edited message's text.
   */
  onSubmit: (text: string) => void;
};

/**
 * Keeps an unsent draft local to one composer while its anchor is virtualized.
 *
 * @param props - Input presentation and submission.
 * @param props.label - Describes the action for the input and submit button.
 * @param props.buffer - Draft owned by this thread or by one open message editor.
 * @param props.onSubmit - Receives trimmed text on Enter or button activation.
 * @returns A single-line editor that clears after submission.
 */
function Composer({ label, buffer, onSubmit }: ComposerProps) {
  const [draft, setDraft] = useCardField(buffer, "draft");
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (draft.trim()) {
          onSubmit(draft.trim());
          setDraft("");
        }
      }}
    >
      <input
        aria-label={label}
        placeholder={label + "…"}
        value={draft}
        onChange={(event) => setDraft(event.currentTarget.value)}
      />
      <button type="submit" disabled={!draft.trim()} aria-label={label} title={label}>
        <Send size={14} />
      </button>
    </form>
  );
}

/** Only replies can be deleted independently of the thread. */
type MessageProps = {
  message: Message;
  resolved: boolean;
  /**
   * Replaces this message only.
   *
   * @param text - New nonempty content.
   * @returns Updates the displayed conversation.
   */
  onSave: (text: string) => void;
  /**
   * Removes this message from the thread.
   *
   * @returns Deletes a reply or the entire thread for its first message.
   */
  onDelete: () => void;
};

/**
 * Switches one message between reading and editing without losing the reply draft.
 *
 * @param props - Message and thread operations.
 * @param props.message - Current author and content.
 * @param props.resolved - Hides editing controls until the thread reopens.
 * @param props.onSave - Replaces the text after submission.
 * @param props.onDelete - Removes this reply or its whole thread.
 * @returns A signed message with local edit controls.
 */
function ThreadMessage({ message, resolved, onSave, onDelete }: MessageProps) {
  const [edit, setEdit] = useCardField(message, "edit");
  return (
    <article>
      <header>
        <strong>{message.author}</strong>
        {!resolved && (
          <button
            aria-label={edit ? "Cancel edit" : "Edit"}
            onClick={() => setEdit(edit ? undefined : { draft: message.text })}
          >
            <Pencil size={14} />
          </button>
        )}
        <button aria-label="Delete message" onClick={onDelete}>
          <Trash2 size={14} />
        </button>
      </header>
      {edit && !resolved ? (
        <Composer
          label="Save"
          buffer={edit}
          onSubmit={(text) => {
            onSave(text);
            setEdit(undefined);
          }}
        />
      ) : (
        <p>{message.text}</p>
      )}
    </article>
  );
}

/**
 * Displays an optional sample message, replies and a reversible resolution state.
 *
 * @param props - Content and cleanup of one panel-local conversation.
 * @param props.thread - Messages, resolution and reply draft owned by the side item.
 * @param props.onRemove - Deletes the thread when its root message or card is removed.
 * @returns The thread and its composer. Resolution hides the composer but keeps the draft.
 */
function CommentThread({ thread, onRemove }: SideCardProps & { thread: Thread }) {
  const [resolved, setResolved] = useCardField(thread, "resolved");
  const [messages, setMessages] = useCardField(thread, "messages");
  return (
    <section className="demo-thread" aria-label="Comment thread">
      <header>
        <MessageSquare size={16} /> {resolved ? "Resolved" : "Comments"}
        <button
          disabled={!messages.length}
          onClick={() => setResolved(!resolved)}
          title={resolved ? "Reopen" : "Resolve"}
          aria-label={resolved ? "Reopen" : "Resolve"}
        >
          {resolved ? <RotateCcw size={15} /> : <Check size={16} />}
        </button>
        <button aria-label="Delete thread" title="Delete thread" onClick={onRemove}>
          <Trash2 size={15} />
        </button>
      </header>
      {messages.map((message, index) => (
        <ThreadMessage
          key={message.id}
          message={message}
          resolved={resolved}
          onSave={(text) =>
            setMessages(
              messages.map((entry) =>
                entry === message ? { ...entry, text, edit: undefined } : entry,
              ),
            )
          }
          onDelete={
            index === 0
              ? onRemove
              : () => setMessages(messages.filter((entry) => entry !== message))
          }
        />
      ))}
      <div hidden={resolved}>
        <Composer
          buffer={thread}
          label={messages.length ? "Reply to comment" : "New comment"}
          onSubmit={(text) =>
            setMessages([...messages, { id: crypto.randomUUID(), author: "You", text }])
          }
        />
      </div>
    </section>
  );
}

/**
 * Creates a conversation that outlives switches between Page and Edgeless.
 *
 * @param initialMessage - Example question. New discussions start empty.
 * @param onRemove - Detaches this conversation from its column.
 * @returns A card with independent messages and drafts for one anchor occurrence.
 */
export function createCommentThread(
  initialMessage: string | undefined,
  onRemove: SideCardProps["onRemove"],
) {
  const messages = initialMessage ? [{ id: "question", author: "Maya", text: initialMessage }] : [];
  return <CommentThread thread={{ messages, resolved: false, draft: "" }} onRemove={onRemove} />;
}
