/** The host chooses how named document columns look in a particular Page. */
import { useLayoutEffect } from "react";
import {
  useReactPanel,
  type ReactEditorExtension,
  type ReactPanelApi,
  useSideColumns,
} from "@chulane/rivto-react";
import { demoColumns } from "./column-options";

const commentColumns = { right: demoColumns.right };

/** Optional live reference to the columns of the inspected journal Page. */
export type DemoLayoutRef = { current?: ReactPanelApi["sideLayout"] };

/**
 * Installs host columns before extensions mount and optionally exposes the Page for inspection.
 *
 * @param inspection - Optional live handle for the playground's primary journal.
 * @returns Extension releasing the handle and columns when the Page is detached.
 */
export function demoColumnsExtension(inspection?: DemoLayoutRef): ReactEditorExtension {
  /**
   * Creates each column once per Page, ignoring nested panels and other surfaces.
   *
   * The document stores membership and order. Renderers register independently
   * of these columns, so removing one extension preserves another's entries.
   * The standalone comment playground only uses the right column.
   *
   * @returns No additional presentation. Unmount releases columns and clears the handle
   * only if another Page has not taken its place.
   * @throws Outside a panel or if a column registration fails.
   */
  function DemoColumns() {
    const panel = useReactPanel();
    useSideColumns(panel.rootBlockId ? demoColumns : commentColumns);
    useLayoutEffect(() => {
      const { sideLayout } = panel;
      if (!inspection || !sideLayout) {
        return;
      }
      inspection.current = sideLayout;
      return () => {
        if (inspection.current === sideLayout) {
          inspection.current = undefined;
        }
      };
    }, [panel]);
    return null;
  }
  return {
    id: "demo.side-columns",
    /**
     * Registers column setup and the inspector in the current surface's panel context.
     *
     * @param editor - Editor owning this demo extension's surface registrations.
     * @returns Installs the columns and inspector until the extension is removed.
     */
    setup: (editor) => {
      editor.extensions.mount(DemoColumns, "beforeSurface");
    },
  };
}
