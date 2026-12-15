/** Persisted author and message shapes shared by comment storage and presentation. */
/** Optional host-provided identity recorded on new comments. */
export type CommentAuthor = {
  /** Stable host account ID. */
  readonly id: string;
  /** Display name captured when a message is created. */
  readonly name: string;
};

/** One independently stored message belonging to a comment thread. */
export type CommentMessage = {
  /** Stable message ID. */
  readonly id: string;
  /** Editor-side ID of the containing thread. */
  readonly threadId: string;
  /** Plain-text message content. */
  readonly content: string;
  /** Time of creation in Unix milliseconds. */
  readonly createdAt: number;
  /** Author captured at creation, when supplied by the host. */
  readonly author?: CommentAuthor;
};
