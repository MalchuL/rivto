import { useContext } from "react";
import { SideColumnContext } from "../components/side-column-provider";

/**
 * Reports whether the caller is rendered inside a side column.
 *
 * The column provider surrounds custom bridges as well as the default renderer.
 * EditorSides clears the inherited column context for its own main content.
 *
 * @returns True under a column provider, false outside a column.
 */
export function useIsInSideColumn(): boolean {
  return useContext(SideColumnContext) !== null;
}
