/** Coordinate measurements and temporary block spacing for one mounted Page. */
import { BLOCK_EDITOR_CLASSES } from "../../../presentation/block-editor-classes";
import { measureSideColumnLayout } from "./measure-side-column-layout";
import { SideColumnSpacing } from "./side-column-spacing";
import type { MeasuredSideItem } from "./internal-types";
import type { SideColumnLayoutContext } from "./types";

/**
 * Reports the top position of each mounted side item immediately, then again
 * when document content or element sizes change. For example, expanding a
 * comment can move the notes below it without changing their document blocks.
 *
 * Multiple changes before the next animation frame share one measurement.
 * If a new margin moves later rows, the following frame measures them again.
 * The Page's `SideColumnLayoutController` creates this observer when it connects
 * the editor surface and has both mounted items and registered column rules.
 * It disposes the observer when the last wrapper unmounts or the Page detaches.
 * Replacing the editor surface or region lookup also releases the old observer
 * before starting another one. Editing a column only changes its registration.
 *
 * Column rules, item order and wrapper registrations remain live between measurements.
 * When a column changes its rules or returns null, the layout controller requests
 * the same pending frame as the browser observers for any remaining items.
 *
 * One instance controls layout updates and cleanup for one mounted Page's
 * side columns. The layout controller calls `scheduleLayoutUpdate()` to queue
 * an update for the next animation frame, `measureLayout()` to position items
 * before paint after a React commit and `dispose()` to cancel pending work,
 * disconnect both observers and restore authored styles. A disposed observer
 * ignores later requests and leaves the styles of any new observer attached
 * to the same container intact.
 */
export class SideColumnLayoutObserver {
  /** Watches the editor's text and children for structural changes that can move anchors. */
  private readonly mutationObserver: MutationObserver;
  /** Watches the editor, container and mounted elements for changes in width or height. */
  private readonly resizeObserver: ResizeObserver;
  /** DOM nodes already watched for size changes, compared by identity across measurements. */
  private readonly observedElements = new Set<Element>();
  /** Temporary styles to restore on unmount or setup failure. */
  private readonly columnSpacing: SideColumnSpacing;
  /** Frame shared by browser notifications and the layout controller, absent between updates. */
  private animationFrameId?: number;
  /** Prevents late callbacks and repeated cleanup from changing a replacement layout. */
  private disposed = false;

  /**
   * Starts watching the editor and measures all mounted side items synchronously.
   *
   * The mutation observer watches the editor for changes to its text and children.
   * The resize observer watches the elements found during measurement. Both
   * request the same pending animation frame so a single edit can trigger only
   * one scheduled pass at a time. If setup or the first publication fails, the
   * constructor releases both observers, pending work and temporary styles.
   *
   * @param context - Page elements, registered column rules, ordered item anchors
   * and side item elements borrowed from the layout controller. Each measurement
   * reads the latest registrations, including edits made after observation began.
   * Structural changes inside the editor surface can move block anchors.
   * @param onLayout - Receives container-relative tops in CSS pixels by item ID
   * during construction and after each update, omitting unmounted items and anchors.
   * @throws Propagates errors from observer setup, initial measurement or publication
   * after disconnecting any active observations and restoring the original styles.
   */
  constructor(
    private readonly context: SideColumnLayoutContext,
    private readonly onLayout: (topsByItemId: ReadonlyMap<string, number>) => void,
  ) {
    this.columnSpacing = new SideColumnSpacing(context.layoutContainer);
    this.resizeObserver = new ResizeObserver(this.scheduleLayoutUpdate);
    this.mutationObserver = new MutationObserver(this.scheduleLayoutUpdate);
    try {
      this.mutationObserver.observe(context.editorSurface, {
        subtree: true,
        childList: true,
        characterData: true,
      });
      this.measureLayout();
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  /**
   * Requests a layout update when column rules change without resizing an
   * element, for example when the gap between notes changes.
   *
   * The layout controller and both browser observers use this same callback. Repeated
   * requests, size changes and subtree notifications share one pending animation
   * frame. On that frame the observer measures the mounted items and their
   * anchors using the current rules, adjusts block spacing and the container's
   * minimum height, then reports item positions relative to the container.
   *
   * @returns Queues one layout update if no frame is pending. Requests and late
   * browser notifications after disposal are ignored.
   */
  readonly scheduleLayoutUpdate = (): void => {
    if (this.disposed || this.animationFrameId !== undefined) {
      return;
    }
    this.animationFrameId = requestAnimationFrame(() => {
      this.animationFrameId = undefined;
      this.measureLayout();
    });
  };

  /**
   * Stops observing the editor and releases the space reserved for side items.
   *
   * Cleanup also runs when the first publication fails, before the layout controller receives
   * this instance. Restoring styles only once matters because a later observer
   * may already own the same container on a second call.
   *
   * @returns Cancels the pending frame, disconnects the mutation and resize
   * observers and restores the original block margins and container minimum height.
   * Subsequent calls leave the current styles and any new observer untouched.
   */
  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    if (this.animationFrameId !== undefined) {
      cancelAnimationFrame(this.animationFrameId);
    }
    this.mutationObserver.disconnect();
    this.resizeObserver.disconnect();
    this.observedElements.clear();
    this.columnSpacing.restore();
  }

  /**
   * Reads all bounds before writing margins or publishing item positions.
   *
   * Each pass updates the resize observer to match the currently mounted
   * elements. When margins change during the first or a later pass, rows may
   * move after measurement. The shared callback requests another frame to
   * measure their new positions before reporting them to the layout controller again.
   *
   * The parent layout effect can commit several updated registrations before a
   * scheduled frame. One measurement here covers those changes and any pending
   * browser notifications. A margin adjustment can request another frame below.
   *
   * For example, two columns reserve space beside the same 30px paragraph.
   * Both notes align with its top. The next paragraph initially starts just
   * below it. All offsets are CSS pixels from the top of the layout container.
   *
   * ```text
   *         Left column       Document          Right column
   *  40px   ┌──────────┐      ┌─────────┐       ┌──────────┐
   *         │ Note L   │      │ Block A │       │ Note R   │
   *  70px   │ 50px     │      └─────────┘       │ 80px     │  ← B started here
   *         │          │           ↕            │          │
   *  90px   └──────────┘       50px extra       │          │
   *                                ↕            │          │
   * 120px                     ┌─────────┐       └──────────┘  ← B starts here now
   *                           │ Block B │
   *                           └─────────┘
   * ```
   *
   * The first pass measures A's shell and row once for both columns. L extends
   * 20px below A and R extends 50px. `SideColumnSpacing.apply` adds the larger
   * amount to A's bottom margin. The next pass sees B at 120px and can place
   * any notes anchored to B using its new position.
   *
   * @returns Applies the spacing and publishes a fresh map of item tops, empty
   * when no mounted item could be matched to a block in this pass. A disposed
   * observer leaves the current Page untouched.
   * @throws Propagates errors from measurement, observation, spacing or publication.
   */
  measureLayout(): void {
    if (this.disposed) {
      return;
    }
    if (this.animationFrameId !== undefined) {
      cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = undefined;
    }
    const { context, onLayout } = this;
    const positionedItems = measureSideColumnLayout(context);
    this.updateResizeTargets(positionedItems);
    const marginsChanged = this.columnSpacing.apply(positionedItems);
    const topsByItemId = new Map<string, number>();
    for (const { id, top } of positionedItems) {
      topsByItemId.set(id, top);
    }
    onLayout(topsByItemId);
    if (marginsChanged) {
      this.scheduleLayoutUpdate();
    }
  }

  /**
   * Updates which DOM elements the browser watches for size changes after
   * each measurement of the side columns.
   *
   * The browser's built-in ResizeObserver reports changes in width or height.
   * For example, an image can finish loading inside Note A and make it taller
   * without adding any DOM nodes. The observer schedules another measurement
   * so the layout can move Note B down to avoid an overlap.
   *
   * ```text
   * Before the image loads       After the image loads
   * Block A   ┌─ Note A ─┐       Block A   ┌─ Note A ─┐
   *           └──────────┘                 │  image   │
   * Block B   ┌─ Note B ─┐       Block B   │          │
   *           └──────────┘                 └──────────┘
   *                                        ┌─ Note B ─┐
   *                                        └──────────┘
   * ```
   *
   * Moving an element without resizing it does not trigger ResizeObserver.
   * A separate browser API, MutationObserver, schedules measurements when
   * text changes or nodes enter or leave the editor surface. For example,
   * scrolling a virtualized editor can replace Block A with Block C in the DOM.
   * The next measurement tells us which elements to watch from then on.
   *
   * ```text
   * Previous pass       Current pass        Action for each shell, row and note
   * Block A + Note A    absent              unobserve()
   * Block B + Note B    Block B + Note B    keep watching the same DOM nodes
   * absent              Block C + Note C    observe()
   * ```
   *
   * Each instance creates one resize observer whose callback schedules a
   * layout pass on the next animation frame. The instance disconnects it
   * when observation ends. Its set of observed elements starts empty and
   * is reused across passes. We update it in place, comparing nodes by
   * identity so a replacement node with the same block ID gets its own
   * observation.
   *
   * The view supplies the layout controller with the editor root (editorSurface) and the shared
   * container for the editor and columns (layoutContainer). We keep watching
   * both for size changes even when no side items can be measured.
   *
   * A short Page can stay at its minimum height while an image loads above
   * an anchor. The row moves without resizing, but the block tree grows.
   * Watch the tree directly inside this editor so one observation covers
   * the preceding blocks without subscribing to each block or nested editor.
   *
   * @param measuredItems - Side items that measureSideColumnLayout could
   * match to mounted blocks in this pass. For each item we watch its own
   * element, the block's row for alignment and the outer shell for changes
   * in the height of the block and its visible children. Items attached to
   * the same block share one observation of its row and one of its shell.
   * @param treeClassName - CSS class identifying the editor's direct child
   * that contains the block tree. Defaults to the built-in BlockTree class.
   * @returns Starts watching new nodes, stops watching nodes no longer needed
   * and leaves existing observations in place for nodes still in use.
   */
  private updateResizeTargets(
    measuredItems: readonly MeasuredSideItem[],
    treeClassName: string = BLOCK_EDITOR_CLASSES.tree,
  ): void {
    const { editorSurface, layoutContainer } = this.context;
    const resizeTargets = new Set<Element>([editorSurface, layoutContainer]);
    // BlockTree must stay a direct child of BlockEditor. A wrapper would hide it
    // from this lookup, and a descendant search could select a nested editor's tree.
    // If a block above the anchor grows while one below shrinks by the same amount,
    // the tree keeps its height and ResizeObserver can miss the anchor's movement.
    for (const child of editorSurface.children) {
      if (child.classList.contains(treeClassName)) {
        resizeTargets.add(child);
        break;
      }
    }
    for (const { anchor, sideItemElement } of measuredItems) {
      resizeTargets.add(anchor.blockShell);
      resizeTargets.add(anchor.blockRow);
      resizeTargets.add(sideItemElement);
    }
    for (const element of this.observedElements) {
      if (!resizeTargets.has(element)) {
        this.resizeObserver.unobserve(element);
        this.observedElements.delete(element);
      }
    }
    for (const element of resizeTargets) {
      if (!this.observedElements.has(element)) {
        this.resizeObserver.observe(element);
        this.observedElements.add(element);
      }
    }
  }
}
