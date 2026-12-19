/** Commit-time registrations used by the Page's anchored column implementation. */
import type { SideColumnLayout } from "../layout";

/**
 * Connects the mounted column and its item wrappers to the layout of one Page.
 *
 * `EditorSides` owns the registrations. The column provider keeps them in a
 * private React context so a host renderer only needs the bridge and its items.
 * `SideColumnView` registers the column's rules and supplies the item callback
 * to its children when React commits their DOM wrappers.
 */
export interface SideColumnRegistrations {
  /**
   * Installs vertical rules for the mounted column and requests a measurement.
   *
   * @param id - Column ID from this Page's snapshot.
   * @param layout - Rules for this occurrence of SideColumnView.
   * @returns A disposer removing only these rules and requesting a fresh layout.
   * @throws If a column mounted after the editor starts observation for its
   * waiting item wrappers and initial measurement or observer setup fails.
   */
  readonly registerColumn: (id: string, layout: SideColumnLayout) => () => void;
  /**
   * Makes an item wrapper available to the enclosing Page's layout observer.
   *
   * The column passes the same callback to all of its mounted items. Each
   * item registers its own element before the parent measures the column.
   *
   * @param id - Item ID unique across this Page's columns. Several items can share a block anchor.
   * @param element - Mounted DOM wrapper whose height determines item placement.
   * @returns A disposer that removes the entry only if it still points to this
   * wrapper. A newer wrapper for the same ID keeps its registration.
   * @throws If a previously empty column receives its first mounted item and
   * starting observation or measuring the newly available layout fails.
   */
  readonly registerItem: (id: string, element: HTMLElement) => () => void;
}
