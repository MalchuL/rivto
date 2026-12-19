/** React boundary between the Page's column snapshots and its DOM layout observer. */
import type { ReactNode } from "react";
import type { SideColumnBridge } from "../../columns";
import type { SideLayoutSource } from "../../controller";
import type { SideLayoutContext } from "../../layout";
import { useSideColumnLayout, useSideColumnSnapshots } from "../hooks";
import { SideColumnItemRegistrationContext, SideColumnItemView } from "./side-column-item-view";
import { SideColumnContext, SideColumnProvider } from "./side-column-provider";
import { SideColumnView } from "./side-column-view";

/** Reuse the same component pair across Pages. Each Page owns its own DOM registrations. */
const anchoredBridge: SideColumnBridge = Object.freeze({
  Column: SideColumnView,
  Item: SideColumnItemView,
});

/** One mounted editor and the independent side content attached to its blocks. */
export type EditorSidesProps = {
  /** Host-owned column membership, independent of which blocks have DOM elements. */
  readonly controller: SideLayoutSource;
  /** Components used by every column renderer on this Page. Defaults to block-anchored placement. */
  readonly bridge?: SideColumnBridge;
  /** Root containing this Page's block shells, or null until the editor attaches. */
  readonly editorSurface: HTMLElement | null;
  /** Borrowed lookup for shells and rows registered by the same editor. */
  readonly blockRegions: SideLayoutContext["blockRegions"];
  /** Existing editor subtree rendered once inside the common positioning container. */
  readonly children?: ReactNode;
};

/**
 * Renders each side item beside the existing editor and keeps it mounted while
 * the editor temporarily omits its anchor, for example in a collapsed outline.
 *
 * The controller supplies one snapshot per column, including empty columns.
 * A `SideColumnProvider` passes the bridge and the current items to each
 * column's registered renderer. With no renderer, the Page renders the whole
 * list using the same bridge. The default bridge places it on the right.
 * Supplying another pair of components lets the same renderer display its
 * items in a different layout without changing the controller or its snapshot.
 *
 * With the anchored bridge, React mounts the items selected by the renderer
 * and applies horizontal placement. The observer writes vertical
 * positions and visibility directly to the mounted item wrappers. A change in
 * the height of a note can therefore move its neighbors without rendering the
 * editor again. The editor and its subscription stay in place.
 * Replacing the surface, lookup or snapshot releases the previous observer,
 * cancels pending frames and restores authored margins. A mounted column can
 * change its own rules or temporarily return null without a new snapshot.
 *
 * React uses the column ID as the provider key. If a column is removed and
 * added again with the same ID and renderer in one React commit, the
 * renderer's local state may persist across the replacement. Changing the
 * bridge's component types can remount their children.
 *
 * A note can itself contain an editor. Each Page resets both registration
 * contexts before rendering its children, so a misplaced column or item
 * cannot overwrite the outer Page's registrations under a matching ID.
 *
 * The package stylesheet includes positioning and initial visibility for the
 * default bridge. This example starts in packages/rivto-page/src next to
 * editor-sides. The host imports the compiled stylesheet once for all Pages.
 *
 * ```ts
 * import { EditorSides } from "./editor-sides";
 * import "@chulane/rivto-page/styles.css";
 * ```
 *
 * @param props - The host's Page content, layout source and mounted editor regions.
 * @param props.controller - Stable snapshot source supplied by the Page owner.
 * @param props.bridge - Optional column and item components shared by host and
 * default renderers. Keep the pair stable to skip renders of unchanged columns.
 * @param props.editorSurface - DOM root to observe, or null to hide all anchored side items.
 * @param props.blockRegions - Resolves each block ID within that surface.
 * @param props.children - The editor and any adjacent content inside the Page.
 * @returns A common positioning container with side columns outside the editor surface.
 * @throws If settings are invalid, subscription fails or initial measurement fails.
 */
export function EditorSides(props: EditorSidesProps) {
  const { controller, bridge = anchoredBridge, editorSurface, blockRegions, children } = props;
  const snapshots = useSideColumnSnapshots(controller);
  const { layoutContainer, registerColumn, registerItem } = useSideColumnLayout(
    snapshots,
    editorSurface,
    blockRegions,
  );

  return (
    <SideColumnContext.Provider value={null}>
      <SideColumnItemRegistrationContext.Provider value={null}>
        <div ref={layoutContainer} data-side-layout>
          <div data-side-layout-content>{children}</div>
          {snapshots.map((column) => (
            <SideColumnProvider
              key={column.id}
              column={column}
              bridge={bridge}
              registerColumn={registerColumn}
              registerItem={registerItem}
            />
          ))}
        </div>
      </SideColumnItemRegistrationContext.Provider>
    </SideColumnContext.Provider>
  );
}
