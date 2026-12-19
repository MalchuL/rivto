/** DOM registrations and the lifetime of one Page's side layout measurement. */
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { SideColumnSnapshot } from "../../columns";
import {
  observeSideColumnLayout,
  type SideColumnLayout,
  type SideColumnLayoutObserver,
  type SideLayoutContext,
} from "../../layout";
import type { SideColumnRegistrations } from "../internal-types";
import { positionSideItems } from "../utils";

/**
 * Measures the registered side items after React commits their wrappers.
 *
 * The item and column maps survive membership changes. Each subscription
 * reads the current elements and vertical rules against one snapshot.
 * Replacing the subscription or unmounting cancels pending measurements,
 * disconnects the observers and restores the original block margins.
 *
 * Child layout effects register the wrappers before the enclosing column
 * supplies its rules. A host renderer can mount later without a new snapshot,
 * so the first column with items starts observation even after an empty commit.
 * A renderer can also show or hide individual items inside a mounted column.
 * Those registrations request a measurement to reposition the remaining items
 * and release any space the hidden items needed. The last wrapper to detach
 * releases the observer. Changing just the rules keeps it attached and requests
 * one frame shared with DOM and size changes.
 *
 * @param snapshots - Ordered columns and items from the borrowed layout source.
 * @param editorSurface - Editor root to observe, or null to hide all mounted items.
 * @param blockRegions - Lookup for shell and row elements within this editor.
 * @returns The container ref and stable callbacks for registering column rules and wrappers.
 * @throws If initial DOM measurement or observer setup fails.
 */
export function useSideColumnLayout(
  snapshots: readonly SideColumnSnapshot[],
  editorSurface: HTMLElement | null,
  blockRegions: SideLayoutContext["blockRegions"],
) {
  const layoutContainer = useRef<HTMLDivElement>(null);
  const { sideItemElements, columnLayouts, updateLayoutObserver, registerColumn, registerItem } =
    useSideColumnRegistrations();

  useLayoutEffect(() => {
    if (!editorSurface) {
      positionSideItems(sideItemElements, new Map());
      return;
    }
    const context = {
      layoutContainer: layoutContainer.current!,
      editorSurface,
      blockRegions,
      sideColumnLayouts: columnLayouts,
      sideItemElements,
    };
    let observer: SideColumnLayoutObserver | undefined;
    updateLayoutObserver.current = () => {
      if (!sideItemElements.size) {
        observer?.dispose();
        observer = undefined;
      } else if (observer) {
        observer.scheduleLayoutUpdate();
      } else {
        observer = observeSideColumnLayout(snapshots, context, (tops) =>
          positionSideItems(sideItemElements, tops),
        );
      }
    };
    updateLayoutObserver.current();
    return () => {
      updateLayoutObserver.current = undefined;
      observer?.dispose();
    };
  }, [
    snapshots,
    editorSurface,
    blockRegions,
    columnLayouts,
    sideItemElements,
    updateLayoutObserver,
  ]);

  return { layoutContainer, registerColumn, registerItem };
}

/**
 * Keeps mounted wrappers and vertical rules local to this occurrence of EditorSides.
 *
 * The callbacks retain their identity when another column changes or the surface
 * is replaced. Cleanup checks the exact registered value so an earlier view cannot
 * remove a newer registration for the same ID.
 *
 * @returns The maps for measurement, the live observer callback ref and the two
 * registration callbacks borrowed by the anchored column and item components.
 * Only the observer owner replaces the callback as the surface, region lookup
 * or snapshot changes.
 */
function useSideColumnRegistrations() {
  const [sideItemElements] = useState(() => new Map<string, HTMLElement>());
  const [columnLayouts] = useState(() => new Map<string, SideColumnLayout>());
  const updateLayoutObserver = useRef<(() => void) | undefined>(undefined);

  const registerItem = useCallback<SideColumnRegistrations["registerItem"]>(
    (id, element) => {
      sideItemElements.set(id, element);
      // When the first column mounts, its rules arrive after the children.
      // Once mounted, the renderer can change just its visible subset of items.
      if (columnLayouts.size) {
        updateLayoutObserver.current?.();
      }
      return () => {
        if (sideItemElements.get(id) === element) {
          sideItemElements.delete(id);
          updateLayoutObserver.current?.();
        }
      };
    },
    [sideItemElements, columnLayouts],
  );
  const registerColumn = useCallback<SideColumnRegistrations["registerColumn"]>(
    (id, layout) => {
      columnLayouts.set(id, layout);
      updateLayoutObserver.current?.();
      return () => {
        if (columnLayouts.get(id) === layout) {
          columnLayouts.delete(id);
          updateLayoutObserver.current?.();
        }
      };
    },
    [columnLayouts],
  );

  return {
    sideItemElements,
    columnLayouts,
    updateLayoutObserver,
    registerColumn,
    registerItem,
  };
}
