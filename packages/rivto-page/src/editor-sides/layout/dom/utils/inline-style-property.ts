/** Preserve authored CSS while applying temporary Page reservations. */
import type { TrackedInlineProperty } from "../internal-types";

/**
 * The part of an element's inline style needed to temporarily change one CSS property.
 * The layout reads the original value and its priority, writes a pixel value,
 * then restores the original declaration when the extra space is no longer needed.
 */
type InlineStyleAccess = Pick<
  CSSStyleDeclaration,
  "getPropertyPriority" | "getPropertyValue" | "setProperty"
>;

/**
 * Captures an authored inline value and priority before temporary layout writes.
 *
 * @param style - Inline style declaration containing the authored property.
 * @param property - CSS property whose authored state must be restored.
 * @returns Original property state with no generated value recorded yet.
 */
export function captureInlineProperty(
  style: InlineStyleAccess,
  property: string,
): TrackedInlineProperty {
  return {
    originalValue: style.getPropertyValue(property),
    originalPriority: style.getPropertyPriority(property),
  };
}

/**
 * Writes the requested pixel value and checks whether the browser actually
 * changed the inline style.
 *
 * Browsers can round two different measurements to the same CSS value.
 * Remember the number requested and the value the browser kept. If both
 * still match on the next pass, skip the write. If a new number rounds to
 * the same value, return false so the caller can stop measuring.
 *
 * @param style - Inline style declaration owning the generated property.
 * @param property - CSS property to update.
 * @param pixels - Exact generated target in CSS pixels.
 * @param savedProperty - Original state and the last generated serialization.
 * @returns Whether the property's serialized value or priority changed.
 */
export function setInlinePixelValue(
  style: InlineStyleAccess,
  property: string,
  pixels: number,
  savedProperty: TrackedInlineProperty,
): boolean {
  const currentValue = style.getPropertyValue(property);
  const currentPriority = style.getPropertyPriority(property);
  if (
    savedProperty.requestedPixels === pixels &&
    savedProperty.serializedValue === currentValue &&
    currentPriority === savedProperty.originalPriority
  ) {
    return false;
  }
  style.setProperty(property, `${pixels}px`, savedProperty.originalPriority);
  savedProperty.requestedPixels = pixels;
  savedProperty.serializedValue = style.getPropertyValue(property);
  return (
    savedProperty.serializedValue !== currentValue ||
    style.getPropertyPriority(property) !== currentPriority
  );
}

/**
 * Restores an authored inline style only when its value or priority differs.
 *
 * @param style - Inline style declaration owning the temporary property.
 * @param property - CSS property to restore.
 * @param savedProperty - Authored inline value and priority captured before layout.
 * @returns Whether restoration changed the inline style.
 */
export function restoreInlineProperty(
  style: InlineStyleAccess,
  property: string,
  savedProperty: TrackedInlineProperty,
): boolean {
  if (
    style.getPropertyValue(property) === savedProperty.originalValue &&
    style.getPropertyPriority(property) === savedProperty.originalPriority
  ) {
    return false;
  }
  style.setProperty(property, savedProperty.originalValue, savedProperty.originalPriority);
  return true;
}
