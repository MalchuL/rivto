import type { ReactEditorApi } from "../../editor/types";
/** Runtime registration for shared Page block dragging in writing pages and canvas cards. */
import { createElement, type ReactNode } from "react";
import { PageDragBoundary } from "../../surfaces/page/page-drag-boundary";
import type { PageDragExtensionOptions } from "./types";

/**
 * Installs the occurrence-owned Page drag boundary used by the independent universal handle.
 *
 * @param reactEditor - Runtime receiving the drag registrations.
 * @param options - Gesture and placement configuration, including the optional
 * host-declared logical document identity shared by replicated views and the
 * optional host handler for releases outside the editor.
 * @returns The Page drag boundary is registered as an editor wrapper.
 * @throws TypeError when `documentIdentity` is provided but is not a non-empty string,
 * or when `onExternalDrop` is provided but is not a function.
 */
export function registerPageDrag(
  reactEditor: ReactEditorApi,
  options: Omit<PageDragExtensionOptions, "children">,
): void {
  const { documentIdentity, onExternalDrop } = options;
  if (
    documentIdentity !== undefined &&
    (typeof documentIdentity !== "string" || !documentIdentity.trim())
  ) {
    throw new TypeError("Page drag documentIdentity must be a non-empty string");
  }
  if (onExternalDrop !== undefined && typeof onExternalDrop !== "function") {
    throw new TypeError("Page drag onExternalDrop must be a function");
  }
  /**
   * Supplies this registration's immutable options to the occurrence-owned Page feature.
   *
   * @param props - Existing surface subtree.
   * @returns Optional Page drag installation around the supplied children.
   */
  const PageBoundary = ({ children }: { readonly children?: ReactNode }) =>
    createElement(PageDragBoundary, { ...options, children });
  reactEditor.surfaces.registerEditorWrapper(PageBoundary);
}
