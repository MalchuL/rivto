import { useLayoutEffect, useRef } from "react";
import type { EditorSidePlacement } from "../types";
import { MIN_EDITOR_SIDE_WIDTH } from "./editor-side-width-value";

const KEYBOARD_RESIZE_STEP = 10;

/** Active pointer resize with the inline preference restored on cancellation. */
interface EditorSideWidthGesture {
  readonly pointerId: number;
  readonly handle: HTMLElement;
  readonly startX: number;
  readonly startWidth: number;
  readonly scale: number;
  readonly maximum: number;
  width: number;
}

/** Props for one editor side's outer-edge width control. */
interface EditorSideWidthHandleProps {
  /** Positioned side item receiving the live preview. */
  readonly item: HTMLElement;
  /** Side whose outer edge moves while its page-facing edge remains pinned. */
  readonly placement: Exclude<EditorSidePlacement, "full">;
  /** Current rendered width exposed to assistive technology. */
  readonly width: number;
  /** Current side-specific viewport limit in local CSS pixels. */
  readonly maximumWidth: number;
  /**
   * Commits a completed pointer or keyboard adjustment.
   *
   * @param width - Preferred width in local CSS pixels, clamped to the current bounds.
   * @returns The width has been submitted to the host.
   */
  readonly updateWidth: (width: number) => void;
}

/** Owns one editor side's transient preview and pointer-capture resources. */
class EditorSideWidthController {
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
    private readonly placement: Exclude<EditorSidePlacement, "full">,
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
      handle,
      startX: event.clientX,
      startWidth,
      scale: (startWidth && this.item.getBoundingClientRect().width / startWidth) || 1,
      maximum: this.maximumWidth,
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
    active.width = this.normalize(active.startWidth + directedDelta, active.maximum);
    this.preview(active.width);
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
      (this.placement === "right" && event.key === "ArrowRight");
    const step = event.shiftKey ? KEYBOARD_RESIZE_STEP * 5 : KEYBOARD_RESIZE_STEP;
    const width = this.normalize(
      this.item.offsetWidth + (movesOutward ? step : -step),
      this.maximumWidth,
    );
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
    this.item.style.removeProperty("--rivto-side-block-resize-width");
    if (active.handle.hasPointerCapture(active.pointerId)) {
      active.handle.releasePointerCapture(active.pointerId);
    }
  };

  /**
   * Applies one preview value while CSS retains viewport and host constraints.
   *
   * @param width - Preferred width in local CSS pixels.
   * @returns Updates the item without triggering React or document history.
   */
  private preview(width: number): void {
    this.item.style.setProperty("--rivto-side-block-resize-width", `${width}px`);
  }

  /**
   * Clamps a requested width to persisted and currently reachable bounds.
   *
   * @param width - Unbounded local CSS-pixel preference.
   * @param maximum - Current viewport-derived upper bound.
   * @returns Rounded width accepted by persistence and reachable by the grip.
   */
  private normalize(width: number, maximum: number): number {
    return Math.round(Math.max(MIN_EDITOR_SIDE_WIDTH, Math.min(maximum, width)));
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

/**
 * Renders one discoverable separator on a editor side's moving outer edge.
 *
 * @param props - Mounted item, side, current preference, and commit callback.
 * @param props.item - Positioned side item receiving transient width previews.
 * @param props.placement - Left or right side determining physical direction.
 * @param props.width - Current rendered width exposed as the separator value.
 * @param props.maximumWidth - Current side-specific viewport limit.
 * @param props.updateWidth - Callback persisting one completed adjustment.
 * @returns An accessible pointer and keyboard width control.
 */
export function EditorSideWidthHandle({
  item,
  placement,
  width,
  maximumWidth,
  updateWidth,
}: EditorSideWidthHandleProps) {
  const controller = useRef<EditorSideWidthController | null>(null);
  useLayoutEffect(() => {
    const resize = new EditorSideWidthController(item, placement, maximumWidth, updateWidth);
    controller.current = resize;
    return () => {
      controller.current = null;
      resize.cancel();
    };
  }, [item, placement, maximumWidth, updateWidth]);

  return (
    <div
      data-editor-control=""
      className="rivto-side-block-resize"
      data-side-block-resize={placement}
      role="separator"
      tabIndex={0}
      aria-label={`Resize ${placement} side note`}
      aria-orientation="vertical"
      aria-valuemin={MIN_EDITOR_SIDE_WIDTH}
      aria-valuemax={maximumWidth}
      aria-valuenow={width}
      onPointerDown={(event) => controller.current?.start(event.nativeEvent, event.currentTarget)}
      onPointerMove={(event) => controller.current?.move(event.nativeEvent)}
      onPointerUp={(event) => controller.current?.finish(event.nativeEvent, "commit")}
      onPointerCancel={(event) => controller.current?.finish(event.nativeEvent, "cancel")}
      onLostPointerCapture={(event) => controller.current?.finish(event.nativeEvent, "cancel")}
      onKeyDown={(event) => controller.current?.resizeWithKeyboard(event.nativeEvent)}
    />
  );
}
