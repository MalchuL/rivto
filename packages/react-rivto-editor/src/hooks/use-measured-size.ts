/** Retains measured dimensions in a block or element's occurrence-local view state. */
import type { ViewState, ViewStateUpdate } from "@chulane/rivto-utils";
import { useCallback, type Dispatch, type SetStateAction } from "react";

interface MeasuredSize {
  readonly width: number;
  readonly height: number;
}

/**
 * Reads and updates one size field without replacing other state for the same ID.
 *
 * The caller supplies the ID-bound subscription and setter. Its editor retains the
 * measurement across renderer remounts and releases it when the identity is removed.
 * Assigning undefined removes only this field; equal dimensions reuse the snapshot.
 *
 * @param viewState - Current record and bound setter from the owning view's hook.
 * @param field - Key owned by the renderer for this measurement.
 * @returns Current size, or undefined if absent or invalid, and a setter accepting
 * replacements or functions of the most recently stored size.
 */
export function useMeasuredSize(
  [state, setState]: readonly [ViewState, Dispatch<ViewStateUpdate>],
  field: string,
): readonly [MeasuredSize | undefined, Dispatch<SetStateAction<MeasuredSize | undefined>>] {
  const setSize = useCallback<Dispatch<SetStateAction<MeasuredSize | undefined>>>(
    (update) =>
      setState((current) => {
        const value = current[field];
        const previous = isMeasuredSize(value) ? value : undefined;
        const next = typeof update === "function" ? update(previous) : update;
        if (next === undefined) {
          if (!Object.hasOwn(current, field)) {
            return current;
          }
          const remaining = { ...current };
          delete remaining[field];
          return remaining;
        }
        if (previous?.width === next.width && previous.height === next.height) {
          return current;
        }
        return { ...current, [field]: next };
      }),
    [field, setState],
  );
  const value = state[field];
  return [isMeasuredSize(value) ? value : undefined, setSize];
}

/**
 * Checks a measurement from the editor's untyped view state.
 *
 * @param value - Value of the renderer's measurement field.
 * @returns Whether both dimensions are finite, with a positive width and
 * nonnegative height.
 */
function isMeasuredSize(value: unknown): value is MeasuredSize {
  if (typeof value !== "object" || value === null || !("width" in value) || !("height" in value)) {
    return false;
  }
  const { width, height } = value;
  return (
    typeof width === "number" &&
    Number.isFinite(width) &&
    width > 0 &&
    typeof height === "number" &&
    Number.isFinite(height) &&
    height >= 0
  );
}
