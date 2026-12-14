import type { SideColumnOptions, SideLayoutController } from "@chulane/rivto-page";

/** Shared column of discussions and notes and the demo's other note locations. */
export const demoColumnOptions = {
  discussion: { position: "right", width: 220, alignment: "top", resize: "item" },
  "left-notes": { position: "left", width: 220, spacing: "flow", resize: "item" },
  "right-notes": { position: "right", width: 220, spacing: "flow", resize: "item" },
  left: { position: "left", width: 220, resize: "item" },
  right: { position: "right", width: 220, resize: "item" },
  after: { position: "center", width: "100%", alignment: "after" },
  overlay: { position: "center", width: "100%", alignment: "after", spacing: "flow" },
} as const satisfies Record<string, SideColumnOptions>;

/** Stable column keys chosen by the demo when inserting editable notes. */
export type NoteColumnId = keyof typeof demoColumnOptions;

/**
 * Borrows a shared column or installs its geometry once for this Page.
 *
 * The document stores membership and order. The Page owns the column until
 * teardown, so removing one renderer never detaches another extension's entries.
 *
 * @param layout - Mounted Page borrowing the current editor's document.
 * @param id - Stable key used for the column in every view of the document.
 * @returns Column owned by this occurrence until its host surface unmounts.
 */
export function getDemoColumn(
  layout: Pick<SideLayoutController, "getColumn" | "addColumn">,
  id: NoteColumnId,
) {
  return layout.getColumn(id) ?? layout.addColumn({ id, ...demoColumnOptions[id] });
}
