/** DOM registrations and the lifetime of one Page's side layout measurement. */
import { useLayoutEffect, useRef, useState } from "react";
import type { SideColumnLayoutContext } from "../../layout";
import { SideColumnLayoutController } from "./side-column-layout-controller";

/**
 * Measures the registered side items after React commits their wrappers.
 *
 * The hook creates one `SideColumnLayoutController` per mounted `EditorSides`.
 * Rendering only prepares its registrations. Once the container ref is attached,
 * the layout effect connects this controller to the Page's DOM and region lookup.
 * Replacing the editor surface or region lookup releases the previous observer
 * first. Cleanup also runs on unmount, cancelling pending measurements,
 * disconnecting the observers and restoring the original block margins.
 *
 * Editing a column changes its own registration. The second layout effect runs
 * after the children have registered their wrappers and ordered items. It places
 * all changed columns in one pass before paint without reconnecting the editor.
 * A local update inside a renderer can run without this hook, so registrations
 * also request a frame that the parent effect can cancel when it measures first.
 *
 * Once observation has started, either of these edits can move the same note.
 * Read each column from top to bottom. React runs layout effects after it has
 * updated the DOM and before the browser paints the result.
 *
 * ```text
 * Host prepends a note                     Renderer changes its own gap
 *          │                                          │
 * EditorSides reads a new snapshot         Column renders without EditorSides
 *          ▼                                          ▼
 * Register the new div and item order      Register the new placement rules
 *          │                                          │
 * One animation frame pending              One animation frame pending
 *          ▼                                          ▼
 * EditorSides layout effect                No parent effect runs this time
 * measureLayoutAfterCommit()                          │
 *          │                                          ▼
 * Cancel the pending frame                 Browser runs the frame callback
 *          └───────────────┐              ┌───────────┘
 *                          ▼              ▼
 *                         observer.measureLayout()
 * ```
 *
 * Both paths read the latest registrations. A change to a block margin can
 * still require a later frame to measure the rows that moved below it.
 *
 * The layout controller retains the item and column maps across these effects.
 * Children can register wrappers before their parent column supplies its rules. A host
 * renderer can mount the first column with items after an empty commit or
 * change which wrappers are visible without changing the snapshot. The layout
 * controller's stable callbacks reach the current attachment to start observation,
 * reposition the remaining items and release space for hidden items. Removing
 * the last wrapper stops observation. Changing just the rules requests the
 * same animation frame as DOM and size changes, keeping the observer attached.
 *
 * @param editorSurface - Editor root to observe, or null to hide all mounted items.
 * @param blockRegions - Lookup for shell and row elements within this editor.
 * @returns The container ref and stable callbacks for registering column rules, ordered items and wrappers.
 * @throws If initial DOM measurement or observer setup fails.
 */
export function useSideColumnLayout(
  editorSurface: HTMLElement | null,
  blockRegions: SideColumnLayoutContext["blockRegions"],
) {
  const layoutContainer = useRef<HTMLDivElement>(null);
  const [layoutController] = useState(() => new SideColumnLayoutController());

  useLayoutEffect(
    () => layoutController.attachToEditor(layoutContainer.current!, editorSurface, blockRegions),
    [layoutController, editorSurface, blockRegions],
  );
  useLayoutEffect(layoutController.measureLayoutAfterCommit);

  const { registerColumnLayout, registerItemElement } = layoutController;
  return { layoutContainer, registerColumnLayout, registerItemElement };
}
