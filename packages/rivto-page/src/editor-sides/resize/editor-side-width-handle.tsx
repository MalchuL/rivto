import { useLayoutEffect, useRef } from "react";
import type { SideColumnOptions } from "../side-column";
import { MIN_EDITOR_SIDE_WIDTH } from "./editor-side-width-value";
import { EditorSideWidthController } from "./editor-side-width-controller";

/** Props for one editor side's outer-edge width control. */
type EditorSideWidthHandleProps = {
  /** Positioned side item receiving the live preview. */
  readonly item: HTMLElement;
  /** Side whose outer edge moves, or the center whose two edges move together. */
  readonly placement: SideColumnOptions["position"];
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
};

/**
 * Renders one discoverable separator on the moving outer edge of an individual resizable item.
 *
 * @param props - Mounted item, side, current preference, and commit callback.
 * @param props.item - Positioned side item receiving transient width previews.
 * @param props.placement - Placement determining physical direction and the pinned edge or center.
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
      aria-label={`Resize ${placement} side content`}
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
