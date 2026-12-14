/** Shared column and per-item resize controls for host content in a Page side column. */
import { createContext, useContext, useLayoutEffect, type ReactNode } from "react";
import type { EditorSidePosition } from "../layout/types";
import type { SideColumnOptions } from "../side-column";
import { EditorSideWidthHandle } from "./editor-side-width-handle";
import {
  assertEditorSideWidth,
  clampEditorSideWidth,
  MAX_EDITOR_SIDE_WIDTH,
  MIN_EDITOR_SIDE_WIDTH,
} from "./editor-side-width-value";

/** Geometry borrowed from the nearest positioned frame in this Page. */
export const SideItemContext = createContext<{
  readonly element: HTMLElement | null;
  readonly placement: SideColumnOptions["position"];
  readonly position: EditorSidePosition | undefined;
} | null>(null);

/** Host-controlled width and persistence for one resizable column item. */
type ResizableSideContentProps = {
  /** Individual width preference in CSS pixels. Omitting it uses the column width. */
  readonly width?: number;
  /**
   * Commits a completed pointer or keyboard adjustment for the item or its whole column.
   *
   * @param width - Preferred width in CSS pixels, limited by the reachable viewport.
   * @returns The host has received the new preference for persistence.
   */
  readonly onWidthChange: (width: number) => void;
  /** Content of the positioned frame. */
  readonly children: ReactNode;
};

/**
 * Adds an accessible width adjustment to an outer item or a pixel-sized center item.
 *
 * A column item can have one such wrapper. The host owns the preference and its
 * history. Pointer previews stay local until completion. Cancellation and unmount
 * release pointer capture and restore the host preference. Center items resize
 * symmetrically around their column line. Percentage-based center items omit this wrapper.
 *
 * @param props - Frame content, individual preference and controlled width commit.
 * @param props.width - Preferred width from 120 through 960 CSS pixels.
 * @param props.onWidthChange - Receives a new width after each completed adjustment.
 * @param props.children - Content displayed inside the frame.
 * @returns Children and a resize handle when the column item is measured.
 * @throws If rendered outside a column item or passed an unsupported width.
 */
export function ResizableSideContent(props: ResizableSideContentProps) {
  const { width, onWidthChange, children } = props;
  const frame = useContext(SideItemContext);
  if (!frame) {
    throw new Error("ResizableSideContent requires an EditorSides column item");
  }
  if (width !== undefined) {
    assertEditorSideWidth(width, "Side item width");
  }
  const { element, placement, position } = frame;
  const maximumWidth = clampEditorSideWidth(position?.maximumWidth ?? MAX_EDITOR_SIDE_WIDTH);
  useLayoutEffect(() => {
    if (!element) {
      return;
    }
    element.style.setProperty("--rivto-side-block-resize-min", `${MIN_EDITOR_SIDE_WIDTH}px`);
    element.style.setProperty("--rivto-side-block-resize-max", `${maximumWidth}px`);
    if (width !== undefined) {
      element.style.setProperty("--rivto-side-block-preferred-width", `${width}px`);
    }
    return () => {
      element.style.removeProperty("--rivto-side-block-resize-min");
      element.style.removeProperty("--rivto-side-block-resize-max");
      element.style.removeProperty("--rivto-side-block-preferred-width");
    };
  }, [element, width, maximumWidth]);

  return (
    <>
      {children}
      {element && position && (
        <EditorSideWidthHandle
          item={element}
          placement={placement}
          width={position.width}
          maximumWidth={maximumWidth}
          updateWidth={onWidthChange}
        />
      )}
    </>
  );
}
