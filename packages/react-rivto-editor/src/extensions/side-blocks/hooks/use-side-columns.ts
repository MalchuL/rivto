/** Binds extension columns to the nearest mounted Page layout. */
import { useLayoutEffect, type ComponentType } from "react";
import type { SideColumnProps } from "@chulane/rivto-page";
import { useReactPanel } from "../../../hooks";

/**
 * Registers named column renderers on the current Page until the owner unmounts.
 *
 * The document stores membership and order. Renderers register independently
 * of these columns, so removing one extension preserves another's entries.
 *
 * @param columns - Stable mapping of unique column IDs to components. Replacing
 * the mapping removes these live columns and creates new ones, losing temporary JSX.
 * @returns Installs the columns where the panel provides a side layout.
 * @throws Outside a panel or when the layout rejects a column ID.
 */
export function useSideColumns(
  columns: Readonly<Record<string, ComponentType<SideColumnProps>>>,
): void {
  const panel = useReactPanel();
  useLayoutEffect(() => {
    // During render the panel can still point to the Page being replaced.
    const { sideLayout } = panel;
    if (!sideLayout) {
      return;
    }
    const added: ReturnType<typeof sideLayout.addColumn>[] = [];
    /**
     * Removes only columns registered by this effect, including partial setup.
     *
     * @returns Releases the local columns while keeping persisted side nodes intact.
     */
    const release = () => {
      for (const column of added) {
        sideLayout.removeColumn(column);
      }
    };
    try {
      for (const [id, render] of Object.entries(columns)) {
        added.push(sideLayout.addColumn({ id, render }));
      }
    } catch (error) {
      release();
      throw error;
    }
    return release;
  }, [panel, columns]);
}
