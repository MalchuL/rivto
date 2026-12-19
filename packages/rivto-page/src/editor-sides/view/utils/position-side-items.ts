/** Vertical placement of mounted side item wrappers. */

/**
 * Moves the mounted wrappers to their measured offsets and hides every item
 * omitted from this pass. A hidden wrapper still has a measurable height when
 * its block reappears. A top of zero is a valid visible position.
 * Making the entire subtree inert excludes it from hit testing and focus
 * even if a nested button sets its own visibility and pointer events.
 *
 * The order of ref registration can differ from vertical order. Match each
 * wrapper to its measured top by its stable ID, unique across all columns.
 *
 * @param sideItemElements - Live wrappers registered by the item refs for this Page.
 * @param tops - CSS pixels from the shared container's top, keyed by side item ID.
 * @returns Updates only changed inline top and visibility declarations and
 * the inert attribute, clearing stale offsets for missing anchors. Restoring
 * the anchor lets the user interact with the same mounted controls again.
 */
export function positionSideItems(
  sideItemElements: ReadonlyMap<string, HTMLElement>,
  tops: ReadonlyMap<string, number>,
): void {
  for (const [id, element] of sideItemElements) {
    const top = tops.get(id);
    const position = top === undefined ? "" : `${top}px`;
    const visibility = top === undefined ? "hidden" : "visible";
    if (element.style.top !== position) {
      element.style.top = position;
    }
    if (element.style.visibility !== visibility) {
      element.style.visibility = visibility;
    }
    element.toggleAttribute("inert", top === undefined);
  }
}
