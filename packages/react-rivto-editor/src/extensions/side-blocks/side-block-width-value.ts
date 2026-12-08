/** Minimum preferred side-column width accepted from records and extension options. */
export const MIN_SIDE_BLOCK_WIDTH = 120;

/** Maximum preferred side-column width accepted from records and extension options. */
export const MAX_SIDE_BLOCK_WIDTH = 960;

/**
 * Reports whether an untrusted value is a supported side-column width.
 *
 * @param value - Persisted or configured value to inspect.
 * @returns Whether value is a finite number within the CSS-pixel width range.
 */
export function isSideBlockWidth(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= MIN_SIDE_BLOCK_WIDTH &&
    value <= MAX_SIDE_BLOCK_WIDTH
  );
}

/**
 * Rejects a persisted or configured width outside the supported CSS-pixel range.
 *
 * @param value - Width to validate.
 * @param label - User-facing source included in the validation error.
 * @returns Confirms the width can be rendered and persisted unchanged.
 * @throws If value is not a finite number from 120 through 960.
 */
export function assertSideBlockWidth(value: unknown, label: string): asserts value is number {
  if (!isSideBlockWidth(value)) {
    throw new RangeError(`${label} must be between 120 and 960 CSS pixels`);
  }
}
