import type { BlockPointerOwnership } from "./block-pointer-ownership";

/**
 * Reserves a Page gesture and keeps its native events on the element that received the press.
 *
 * Capture starts before the first move can leave the document. A click on a
 * stationary control still targets that control. Synthetic events only reserve
 * the gesture.
 *
 * @param pointer - Exclusive reservation shared by selection and block dragging.
 * @param target - Original event element admitted by the gesture controller.
 * @param event - Pointer-down event whose pointer is still pressed.
 * @returns Idempotent cleanup for the reservation and capture, or undefined if already reserved.
 * @throws If the browser rejects capture, after releasing the reservation.
 */
export function captureBlockPointer(
  pointer: Pick<BlockPointerOwnership, "acquire">,
  target: Element,
  event: PointerEvent,
): (() => void) | undefined {
  const release = pointer.acquire();
  if (!release || !event.isTrusted) {
    return release;
  }
  const { pointerId } = event;
  try {
    target.setPointerCapture(pointerId);
  } catch (error) {
    release();
    throw error;
  }
  let released = false;
  return () => {
    if (released) {
      return;
    }
    released = true;
    release();
    if (target.hasPointerCapture(pointerId)) {
      target.releasePointerCapture(pointerId);
    }
  };
}
