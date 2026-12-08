type InlineStyle = Pick<
  CSSStyleDeclaration,
  "getPropertyPriority" | "getPropertyValue" | "setProperty"
>;

/** Authored inline property state plus the last generated browser serialization. */
export interface TrackedInlineStyle {
  /** Original inline property value, or an empty string if unset. */
  readonly value: string;
  /** Original inline property priority. */
  readonly priority: string;
  /** Exact numeric target last passed to the inline style. */
  requested?: number;
  /** Inline value read back after writing that target. */
  serialized?: string;
}

/**
 * Captures an authored inline value and priority before temporary layout writes.
 *
 * @param style - Inline style declaration containing the authored property.
 * @param property - CSS property whose authored state must be restored.
 * @returns Original property state with no generated value recorded yet.
 */
export function captureInlineStyle(style: InlineStyle, property: string): TrackedInlineStyle {
  return {
    value: style.getPropertyValue(property),
    priority: style.getPropertyPriority(property),
  };
}

/**
 * Applies generated pixels once per target and reports the browser's serialized effect.
 *
 * A changed target may serialize to the current value. That setter is remembered but
 * reported as unchanged so normalized values cannot schedule another measurement loop.
 *
 * @param style - Inline style declaration owning the generated property.
 * @param property - CSS property to update.
 * @param pixels - Exact generated target in CSS pixels.
 * @param tracked - Original state and the last generated serialization.
 * @returns Whether the property's serialized value or priority changed.
 */
export function setGeneratedCssPixels(
  style: InlineStyle,
  property: string,
  pixels: number,
  tracked: TrackedInlineStyle,
): boolean {
  const current = style.getPropertyValue(property);
  const currentPriority = style.getPropertyPriority(property);
  if (
    tracked.requested === pixels &&
    tracked.serialized === current &&
    currentPriority === tracked.priority
  ) {
    return false;
  }
  style.setProperty(property, `${pixels}px`, tracked.priority);
  tracked.requested = pixels;
  tracked.serialized = style.getPropertyValue(property);
  return tracked.serialized !== current || style.getPropertyPriority(property) !== currentPriority;
}

/**
 * Restores an authored inline style only when its value or priority differs.
 *
 * @param style - Inline style declaration owning the temporary property.
 * @param property - CSS property to restore.
 * @param tracked - Authored inline value and priority captured before layout.
 * @returns Whether restoration changed the inline style.
 */
export function restoreInlineStyle(
  style: InlineStyle,
  property: string,
  tracked: TrackedInlineStyle,
): boolean {
  if (
    style.getPropertyValue(property) === tracked.value &&
    style.getPropertyPriority(property) === tracked.priority
  ) {
    return false;
  }
  style.setProperty(property, tracked.value, tracked.priority);
  return true;
}
