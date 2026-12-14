import type { SideColumnOptions } from "../side-column";
import { clampEditorSideWidth } from "./editor-side-width-value";

/** Width adjustment in local CSS pixels for one unmodified arrow press. */
const KEYBOARD_RESIZE_STEP = 10;

/** Active pointer resize with the inline preference restored on cancellation. */
type EditorSideWidthGesture = {
  readonly pointerId: number;
  readonly targets: readonly HTMLElement[];
  readonly handle: HTMLElement;
  readonly startX: number;
  readonly startWidth: number;
  readonly scale: number;
  width: number;
};

/** Owns one editor side's transient preview and pointer-capture resources. */
export class EditorSideWidthController {
  private gesture: EditorSideWidthGesture | undefined;

  /**
   * Creates a controller borrowed by one mounted outer-edge handle.
   *
   * @param item - Positioned side item whose inline preference previews width.
   * @param placement - Side determining the moving outer edge and drag direction.
   * @param maximumWidth - Current viewport space beyond the pinned page-facing edge.
   * @param updateWidth - Persistence callback invoked once after a completed change.
   */
  constructor(
    private readonly item: HTMLElement,
    private readonly placement: SideColumnOptions["position"],
    private readonly maximumWidth: number,
    private readonly updateWidth: (width: number) => void,
  ) {}

  /**
   * Starts a primary-button resize without writing document history.
   *
   * @param event - Pointer down on the outer-edge separator.
   * @param handle - Separator that owns capture until completion or cancellation.
   * @returns Captures the pointer and snapshots the current rendered width.
   * @throws If pointer capture fails after the gesture has started.
   */
  start(event: PointerEvent, handle: HTMLElement): void {
    if (event.button !== 0 || this.gesture) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const startWidth = this.item.offsetWidth;
    this.gesture = {
      pointerId: event.pointerId,
      targets: this.previewTargets(),
      handle,
      startX: event.clientX,
      startWidth,
      scale: (startWidth && this.item.getBoundingClientRect().width / startWidth) || 1,
      width: startWidth,
    };
    try {
      handle.setPointerCapture(event.pointerId);
      handle.dataset.resizing = "true";
      const view = this.item.ownerDocument.defaultView;
      view?.addEventListener("blur", this.cancel);
      view?.addEventListener("keydown", this.cancelOnEscape, true);
    } catch (error) {
      this.cancel();
      throw error;
    }
  }

  /**
   * Applies a bounded local preview for the active pointer.
   *
   * @param event - Captured pointer movement; unrelated pointers are ignored.
   * @returns Updates only the rendered preferred width, without document writes.
   */
  move(event: PointerEvent): void {
    const active = this.gesture;
    if (!active || active.pointerId !== event.pointerId) {
      return;
    }
    const delta = (event.clientX - active.startX) / active.scale;
    const directedDelta = this.placement === "left" ? -delta : delta;
    const multiplier = this.placement === "center" ? 2 : 1;
    active.width = this.normalize(active.startWidth + directedDelta * multiplier);
    for (const target of active.targets) {
      target.style.setProperty("--rivto-side-block-resize-width", `${active.width}px`);
    }
  }

  /**
   * Restores transient styles and optionally persists one completed gesture.
   *
   * @param event - Pointer release, cancellation, or lost capture.
   * @param outcome - Whether the latest pointer position should be committed.
   * @returns Matching cancellation performs no write; a no-op release also skips history.
   */
  finish(event: PointerEvent, outcome: "commit" | "cancel"): void {
    const active = this.gesture;
    if (!active || active.pointerId !== event.pointerId) {
      return;
    }
    if (outcome === "commit") {
      this.move(event);
    }
    const changed = outcome === "commit" && active.width !== active.startWidth;
    const width = active.width;
    this.cancel();
    if (changed) {
      this.updateWidth(width);
    }
  }

  /**
   * Commits one physical arrow-key step from the current rendered width.
   *
   * @param event - Keyboard input delivered by the focused separator.
   * @returns Supported horizontal arrows commit one bounded width update.
   */
  resizeWithKeyboard(event: KeyboardEvent): void {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const movesOutward =
      (this.placement === "left" && event.key === "ArrowLeft") ||
      (this.placement !== "left" && event.key === "ArrowRight");
    const step = event.shiftKey ? KEYBOARD_RESIZE_STEP * 5 : KEYBOARD_RESIZE_STEP;
    const width = this.normalize(this.item.offsetWidth + (movesOutward ? step : -step));
    if (width !== this.item.offsetWidth) {
      this.updateWidth(width);
    }
  }

  /**
   * Cancels the active gesture and restores its original inline preference.
   *
   * @returns Releases capture and listeners; repeated calls have no effect.
   */
  readonly cancel = (): void => {
    const active = this.gesture;
    if (!active) {
      return;
    }
    this.gesture = undefined;
    const view = this.item.ownerDocument.defaultView;
    view?.removeEventListener("blur", this.cancel);
    view?.removeEventListener("keydown", this.cancelOnEscape, true);
    active.handle.removeAttribute("data-resizing");
    for (const target of active.targets) {
      target.style.removeProperty("--rivto-side-block-resize-width");
    }
    if (active.handle.hasPointerCapture(active.pointerId)) {
      active.handle.releasePointerCapture(active.pointerId);
    }
  };

  /**
   * Selects frames for a local preview while CSS retains viewport and host constraints.
   *
   * Only direct siblings in this Page layer share a column. Nested occurrences
   * can legitimately reuse the same column ID without participating in this drag.
   *
   * @returns This frame or all mounted frames of the same column at pointer down.
   */
  private previewTargets(): readonly HTMLElement[] {
    const { sideResize, sideColumnId } = this.item.dataset;
    const layer = this.item.parentElement;
    if (sideResize !== "column" || !layer) {
      return [this.item];
    }
    return Array.from(layer.children).filter(
      (child): child is HTMLElement =>
        child instanceof this.item.ownerDocument.defaultView!.HTMLElement &&
        child.dataset.sideColumnId === sideColumnId,
    );
  }

  /**
   * Clamps a requested width to persisted and currently reachable bounds.
   *
   * @param width - Unbounded local CSS-pixel preference.
   * @returns Rounded width accepted by persistence and reachable by the grip.
   */
  private normalize(width: number): number {
    return Math.round(clampEditorSideWidth(width, this.maximumWidth));
  }

  /**
   * Cancels pointer preview before Escape can reach surrounding editor UI.
   *
   * @param event - Captured window keyboard event.
   * @returns Escape rolls back the gesture; other keys retain native behavior.
   */
  private readonly cancelOnEscape = (event: KeyboardEvent): void => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      this.cancel();
    }
  };
}
