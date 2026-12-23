/** React boundary between the Page's column snapshots and its DOM layout observer. */
import type { ReactNode } from "react";
import type { SideColumnBridge } from "../../bridge";
import type { SideColumnSnapshotSource } from "../../controller";
import type { SideColumnLayoutContext } from "../../layout";
import { useSideColumnLayout, useSideColumnSnapshots } from "../hooks";
import { SideColumnContext, SideColumnProvider } from "./side-column-provider";
import { SideColumnView } from "./side-column-view";
import { SideItemRegistrationContext, SideItemView } from "./side-item-view";

/** Reuse the same component pair across Pages. Each Page owns its own DOM registrations. */
const anchoredBridge: SideColumnBridge = Object.freeze({
  Column: SideColumnView,
  Item: SideItemView,
});

/** One mounted editor and the independent side content attached to its blocks. */
export type EditorSidesProps = {
  /** Host-owned column membership, independent of which blocks have DOM elements. */
  readonly controller: SideColumnSnapshotSource;
  /** Components used by every column renderer on this Page. Defaults to block-anchored placement. */
  readonly bridge?: SideColumnBridge;
  /** Root containing this Page's block shells, or null until the editor attaches. */
  readonly editorSurface: HTMLElement | null;
  /** Borrowed lookup for shells and rows registered by the same editor. */
  readonly blockRegions: SideColumnLayoutContext["blockRegions"];
  /** Makes the editor and all column controls inert while their host is inactive. Defaults to false. */
  readonly inert?: boolean;
  /** Existing editor subtree rendered once inside the common positioning container. */
  readonly children?: ReactNode;
};

/**
 * Renders each side item beside the existing editor and keeps it mounted while
 * the editor temporarily omits its anchor, for example in a collapsed outline.
 *
 * The host's `SideColumnsController` supplies one snapshot per column, including
 * empty columns. A `SideColumnProvider` passes the bridge and the current items
 * to each column's registered renderer. With no renderer, the Page renders the whole
 * list using the same bridge. The default bridge places it on the right.
 * Supplying another pair of components lets the same renderer display its
 * items in a different layout without changing the controller or its snapshot.
 *
 * With the anchored bridge, React mounts the items selected by the renderer
 * and applies horizontal placement. Each mounted `EditorSides` owns a
 * `SideColumnLayoutController`. It reads the offsets reported by
 * `SideColumnLayoutObserver` and writes the resulting vertical
 * positions and visibility directly to the mounted item wrappers. A change in
 * the height of a note can therefore move its neighbors without rendering the
 * editor again. The editor and its subscription stay in place.
 * Replacing the surface or region lookup releases the previous observer,
 * cancels pending frames and restores authored margins. Each mounted column
 * registers its own ordered items and placement rules. Editing one column
 * leaves its siblings registered. A mounted column can also change its own
 * rules or temporarily return null without a new snapshot.
 *
 * A host can show the same notes in two panels. Each panel has its own editor
 * surface and block regions. Here the same paragraph sits lower in the second
 * panel because the narrower text above it wraps onto more lines.
 *
 * ```text
 *                    SideColumnsController (host)
 *                    Note A follows block-1
 *        ┌──────────────────────┴────────────────────┐
 *        ▼                                           ▼
 * EditorSides (wide panel)                     EditorSides (narrow panel)
 * └─ SideColumnLayoutController                └─ SideColumnLayoutController
 *    block-1 row at 40px                          block-1 row at 130px
 *    Note A div → top = 40px                      Note A div → top = 130px
 * ```
 *
 * Both views use top alignment. Each offset starts at that panel's own
 * layout container. Closing the wide panel releases its subscription and DOM
 * observations. Note A stays mounted in the narrow panel at 130px.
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
 * default bridge. This example uses the package entry point for both the
 * component and its styles. The host imports the compiled stylesheet once for all Pages.
 *
 * ```ts
 * import { EditorSides } from "@chulane/rivto-page";
 * import "@chulane/rivto-page/styles.css";
 * ```
 *
 * @param props - The host's Page content, column snapshot source and mounted editor regions.
 * @param props.controller - Stable snapshot source supplied by the Page owner.
 * @param props.bridge - Optional column and item components shared by host and
 * default renderers. Keep the pair stable to skip renders of unchanged columns.
 * @param props.editorSurface - DOM root to observe, or null to hide all anchored side items.
 * @param props.blockRegions - Resolves each block ID within that surface.
 * @param props.inert - Suspend focus and pointer interaction inside the mounted
 * container, including custom columns and their toolbars, from the first render.
 * Defaults to false.
 * Re-enabling the container preserves each unplaced item's own inert attribute.
 * @param props.children - The editor and any adjacent content inside the Page.
 * @returns A common positioning container with side columns outside the editor surface.
 * @throws If settings are invalid, subscription fails or initial measurement fails.
 */
export function EditorSides(props: EditorSidesProps) {
  const {
    controller,
    bridge = anchoredBridge, // Use the built-in block-anchored bridge by default when props.bridge is omitted or undefined.
    editorSurface,
    blockRegions,
    inert = false,
    children,
  } = props;
  const snapshots = useSideColumnSnapshots(controller);
  const { layoutContainer, registerColumnLayout, registerItemElement } = useSideColumnLayout(
    editorSurface,
    blockRegions,
  );
  // The shared parent must be inert before React runs autoFocus on a custom
  // bridge's controls outside the editor root. A parent layout effect runs too late.
  // React 18 requires a string for inert, and React 19 treats an empty string as false.
  const inertAttributes: Record<string, string> = inert ? { inert: "inert" } : {};

  return (
    <SideColumnContext.Provider value={null}>
      <SideItemRegistrationContext.Provider value={null}>
        <div ref={layoutContainer} data-side-layout {...inertAttributes}>
          <div data-side-layout-content>{children}</div>
          {snapshots.map((column) => (
            <SideColumnProvider
              key={column.id}
              column={column}
              bridge={bridge}
              registerColumnLayout={registerColumnLayout}
              registerItemElement={registerItemElement}
            />
          ))}
        </div>
      </SideItemRegistrationContext.Provider>
    </SideColumnContext.Provider>
  );
}
