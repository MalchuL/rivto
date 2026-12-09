/** Authored inline property state plus the last generated browser serialization. */
export type TrackedInlineStyle = {
  /** Original inline property value, or an empty string if unset. */
  readonly value: string;
  /** Original inline property priority. */
  readonly priority: string;
  /** Exact numeric target last passed to the inline style. */
  requested?: number;
  /** Inline value read back after writing that target. */
  serialized?: string;
};
