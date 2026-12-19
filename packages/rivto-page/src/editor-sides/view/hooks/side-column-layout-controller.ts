/** DOM registrations, observation and vertical placement for one mounted Page. */
import {
  SideColumnLayoutObserver,
  type SideColumnLayoutContext,
  type SideColumnLayoutRegistration,
  type SideColumnRegistrations,
} from "../../layout";

/** The active editor surface, retained even while its renderers show no side items. */
interface SideColumnLayoutAttachment {
  /** Borrowed Page elements and region lookup with live maps owned by the layout controller. */
  readonly context: SideColumnLayoutContext;
  /** Measures this attachment from the first mounted wrapper to the last removal. */
  observer?: SideColumnLayoutObserver;
}

/**
 * Keeps mounted wrappers and vertical rules local to this occurrence of EditorSides.
 *
 * Each mounted `SideColumnView` registers its own placement rules and ordered
 * items from the host's snapshot. Each `SideItemView` registers its DOM
 * wrapper separately. This controller combines the registrations to place
 * visible items beside their blocks without subscribing to the host's columns.
 *
 * To position a comment, the observer needs three pieces of information.
 * The column says which block it follows and where it belongs in the list.
 * The item supplies a div to measure. The editor supplies the block's bounds.
 *
 * ```text
 * SideColumnView       → registerColumnLayout(columnId, layout, items)
 * SideItemView         → registerItemElement(itemId, element)
 * useSideColumnLayout  → attachToEditor(layoutContainer, editorSurface, blockRegions)
 *
 *              sideColumnLayouts entry for columnId
 *                       │ each item in order
 *          ┌────────────┴────────────────────────┐
 *          ▼                                     ▼
 *       item.id                            item.blockAnchorId
 *          │                                     │
 *   sideItemElements                       blockRegions
 *          │ comment div                         │ block shell and row
 *          └────────────┬────────────────────────┘
 *                       ▼
 *             SideColumnLayoutObserver
 *                       │ top by item ID
 *                       ▼
 *             positionSideItems → top, visibility and inert on each div
 * ```
 *
 * The callbacks retain their identity when another column changes or the surface
 * is replaced. Cleanup checks the exact registered value so an earlier view cannot
 * remove a newer registration for the same ID. The anchored column and item
 * components borrow only those two callbacks. The layout controller keeps the maps for
 * measurement and replaces the observer when the editor surface or region lookup
 * changes. Editing items in one column updates its registration in place.
 * Creating the layout controller during render starts no observation.
 */
export class SideColumnLayoutController implements SideColumnRegistrations {
  /** Mounted wrappers keyed by item ID across all columns of this Page. */
  private readonly sideItemElements = new Map<string, HTMLElement>();
  /** Vertical rules and ordered item anchors keyed by the ID of each mounted column. */
  private readonly sideColumnLayouts = new Map<string, SideColumnLayoutRegistration>();
  /**
   * Retained across commits while the editor surface and region lookup stay
   * unchanged, including when a column changes. Absent without a surface or after cleanup.
   */
  private attachment?: SideColumnLayoutAttachment;
  /** True until the next measurement includes the latest column and wrapper registrations. */
  private registrationsChanged = false;

  /**
   * Registers the column's rules and ordered items, starting observation if its children already mounted.
   *
   * Suppose the user prepends B to a column containing A. With `item.id` as
   * each React key, A keeps its existing div and B's div registers last.
   * Reading the wrappers in insertion order would put B below A. The column
   * supplies the new order in `items`.
   *
   * ```text
   * Both notes follow block-1. Top alignment, 20px notes, 8px gap.
   *
   *                              Before prepend      After prepend
   * sideItemElements keys        [A]                 [A, B]
   * Column items                 [A]                 [B, A]
   *
   * 40px  ┌─ block-1 ─┐          ┌─ A ─────┐         ┌─ B ─────┐
   * 60px  │           │          └─────────┘         └─────────┘
   * 68px  │           │                              ┌─ A ─────┐
   * 88px  └───────────┘                              └─────────┘
   * ```
   *
   * A moves to 40 + 20 + 8 = 68px from the container top. Its input keeps
   * the same DOM node, so a draft can stay focused while the stack changes.
   *
   * @param columnId - Column ID from the Page snapshot.
   * @param layout - Vertical placement rules for the current column view.
   * @param items - Borrowed side items from this column's snapshot. Measurement reads only
   * their IDs and block anchors in list order, skipping items without mounted wrappers.
   * @returns A disposer removing these rules and items while they still belong to this view.
   * @throws If starting observation or measuring the waiting wrappers fails.
   */
  readonly registerColumnLayout: SideColumnRegistrations["registerColumnLayout"] = (
    columnId,
    layout,
    items,
  ) => this.register(this.sideColumnLayouts, columnId, { layout, items });

  /**
   * Registers a mounted wrapper, including one made visible after an empty commit.
   *
   * @param itemId - Item ID unique across all columns on this Page.
   * @param element - DOM wrapper whose height and position follow the current layout.
   * @returns A disposer removing this wrapper and releasing observation after the last item.
   * @throws If the first wrapper starts observation and setup or measurement fails.
   */
  readonly registerItemElement: SideColumnRegistrations["registerItemElement"] = (
    itemId,
    element,
  ) => this.register(this.sideItemElements, itemId, element);

  /**
   * Connects this Page's mounted side columns to the editor elements committed by React.
   *
   * The item and column maps survive membership changes. Each measurement
   * reads the current elements, vertical rules and ordered items registered by
   * the mounted views. The editor connection survives changes to those maps.
   * Replacing the subscription or unmounting cancels pending measurements,
   * disconnects the observers and restores the original block margins.
   * A failed first measurement leaves no attachment for later registrations
   * to restart. The children retain their own registrations across a retry.
   *
   * @param layoutContainer - Common positioning origin for the editor and all columns.
   * @param editorSurface - Editor root to observe, or null to hide all mounted items.
   * @param blockRegions - Lookup for shell and row elements within this editor.
   * @returns A disposer releasing only this attachment, safe to call again after a remount.
   * @throws If initial DOM measurement or observer setup fails.
   */
  attachToEditor(
    layoutContainer: HTMLElement,
    editorSurface: HTMLElement | null,
    blockRegions: SideColumnLayoutContext["blockRegions"],
  ): () => void {
    this.detach();
    if (!editorSurface) {
      this.positionSideItems(new Map());
      return () => {};
    }
    const attachment = {
      context: {
        layoutContainer,
        editorSurface,
        blockRegions,
        sideColumnLayouts: this.sideColumnLayouts,
        sideItemElements: this.sideItemElements,
      },
    };
    this.updateLayoutObserver(attachment);
    this.attachment = attachment;
    return () => {
      if (this.attachment === attachment) {
        this.detach();
      }
    };
  }

  /**
   * Places edited items once after React has committed all columns of EditorSides.
   *
   * An insertion can register many wrappers and change several columns in one commit.
   * Wait for the parent layout effect before measuring their combined spacing. A
   * renderer that changes its own state without rendering EditorSides still gets
   * the animation frame requested by its registrations.
   *
   * @returns Measures the registered columns before paint when their order, rules or
   * wrappers changed. Skips redundant reads after the observer's initial measurement
   * and on commits that left the registrations untouched.
   * @throws If measuring the newly committed elements or applying their positions fails.
   */
  readonly measureLayoutAfterCommit = (): void => {
    if (this.registrationsChanged) {
      this.attachment?.observer?.measureLayout();
    }
  };

  /**
   * Releases the current observer without removing registrations owned by child views.
   *
   * @returns Cancels pending layout and restores authored spacing before a new attachment.
   */
  private detach(): void {
    this.attachment?.observer?.dispose();
    this.attachment = undefined;
    this.registrationsChanged = false;
  }

  /**
   * Replaces the column registration or wrapper for one ID and updates the live measurement.
   *
   * If measurement throws, the caller never receives a disposer. Restore the
   * previous entry so a failed mount cannot retain a wrapper or hide its predecessor.
   *
   * @param entries - The mounted column registrations or item wrappers for this Page.
   * @param id - Column or item ID in the corresponding map.
   * @param value - Current registration supplied by the view's layout effect.
   * @returns A disposer releasing this value once, even if React later reuses it.
   * @throws Propagates initial observation and layout errors after restoring the entry.
   */
  private register<T extends SideColumnLayoutRegistration | HTMLElement>(
    entries: Map<string, T>,
    id: string,
    value: T,
  ): () => void {
    const previous = entries.get(id);
    entries.set(id, value);
    try {
      this.updateLayoutObserver();
    } catch (error) {
      if (previous === undefined) {
        entries.delete(id);
      } else {
        entries.set(id, previous);
      }
      throw error;
    }
    let active = true;
    return () => {
      if (!active) {
        return;
      }
      active = false;
      if (entries.get(id) === value) {
        entries.delete(id);
        this.updateLayoutObserver();
      }
    };
  }

  /**
   * Starts, refreshes or releases observation as the mounted registrations change.
   *
   * Child layout effects register the wrappers before the enclosing column
   * supplies its rules. A host renderer can mount later without a new snapshot,
   * so the first column with items starts observation even after an empty commit.
   * A renderer can also show or hide individual items inside a mounted column.
   * Those registrations request a measurement to reposition the remaining items
   * and release any space the hidden items needed. The last wrapper to detach
   * releases the observer. Changing just the rules keeps it attached and requests
   * one frame shared with DOM and size changes. If EditorSides also renders,
   * its layout effect applies the combined changes before that frame instead.
   *
   * A column can appear after the editor has already mounted. In this example
   * it is the only column, and the renderer can hide and show its only note.
   *
   * ```text
   * Event                           Editor attached    Layout observer
   * attachToEditor with a surface         yes          absent
   *   registerItemElement(A, div)         yes          absent until rules arrive
   *   registerColumnLayout(…)             yes          created, measures A now
   *   unmount only A's wrapper            yes          disposed, margins restored
   *   mount A's wrapper again             yes          new observer measures A
   * release the editor attachment          no          disposed, margins restored
   * ```
   *
   * @param attachment - New attachment during setup, otherwise the currently mounted Page.
   * @returns Updates observation only when attached. Waits for both a wrapper and
   * column rules before the first measurement.
   * @throws If creating the observer or measuring the initial layout fails.
   */
  private updateLayoutObserver(attachment = this.attachment): void {
    if (!attachment) {
      return;
    }
    if (!this.sideItemElements.size) {
      attachment.observer?.dispose();
      attachment.observer = undefined;
      this.registrationsChanged = false;
    } else if (attachment.observer) {
      this.registrationsChanged = true;
      attachment.observer.scheduleLayoutUpdate();
    } else if (this.sideColumnLayouts.size) {
      // When the first column mounts, its rules arrive after the children.
      // Once mounted, the renderer can change just its visible subset of items.
      attachment.observer = new SideColumnLayoutObserver(
        attachment.context,
        this.positionSideItems,
      );
    }
  }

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
   * The item refs register the live wrappers in this Page's sideItemElements map.
   * Publishing the positions consumes pending registration changes whether React
   * or a browser animation frame requested this measurement.
   *
   * For example, virtualization can remove a row while the user has a draft
   * in its note. Here the column contains one top-aligned note. The same
   * wrapper goes through all three states as the row leaves and returns.
   *
   * ```text
   * Block row             tops.get(id)    Inline top    Visibility    Inert
   * At container origin        0            0px          visible       no
   * Outside the DOM        undefined       cleared       hidden        yes
   * Mounted again             40           40px          visible       no
   * ```
   *
   * @param tops - CSS pixels from the shared container's top, keyed by side item ID.
   * @returns Updates only changed inline top and visibility declarations and
   * the inert attribute, clearing stale offsets for missing anchors. Restoring
   * the anchor lets the user interact with the same mounted controls again.
   */
  private readonly positionSideItems = (tops: ReadonlyMap<string, number>): void => {
    this.registrationsChanged = false;
    for (const [id, element] of this.sideItemElements) {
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
  };
}
