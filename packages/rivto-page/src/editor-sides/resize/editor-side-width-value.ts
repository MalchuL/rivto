/** Minimum preferred individual width accepted from persisted records and resize controls. */
export const MIN_EDITOR_SIDE_WIDTH = 120;

/** Maximum preferred individual width accepted from persisted records and resize controls. */
export const MAX_EDITOR_SIDE_WIDTH = 960;

/**
 * Reports whether an untrusted value is a supported width for a manually resizable item.
 *
 * @param value - Persisted or configured value to inspect.
 * @returns Whether value is a finite number within the CSS-pixel width range.
 */
export function isEditorSideWidth(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= MIN_EDITOR_SIDE_WIDTH &&
    value <= MAX_EDITOR_SIDE_WIDTH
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
export function assertEditorSideWidth(value: unknown, label: string): asserts value is number {
  if (!isEditorSideWidth(value)) {
    throw new RangeError(
      `${label} must be between ${MIN_EDITOR_SIDE_WIDTH} and ${MAX_EDITOR_SIDE_WIDTH} CSS pixels`,
    );
  }
}

/**
 * Restricts a local CSS-pixel width to the supported minimum and reachable upper bound.
 *
 * @param width - Unbounded width measured from the viewport or requested by the handle.
 * @param maximum - Upper bound in local CSS pixels, defaulting to the largest supported width.
 * @returns Clamped width with fractional precision preserved for layout.
 */
export function clampEditorSideWidth(width: number, maximum = MAX_EDITOR_SIDE_WIDTH): number {
  return Math.max(MIN_EDITOR_SIDE_WIDTH, Math.min(maximum, width));
}
