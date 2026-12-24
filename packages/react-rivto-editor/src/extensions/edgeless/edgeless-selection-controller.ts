import { isSelectionTogglePress } from "../../managers/keyboard/selection";
import { CanvasMarquee, CanvasViewport } from "@chulane/rivto-edgeless/browser";
import type { ReactPanelApi } from "../../panels/types";
import type { EdgelessSelectionRuntime } from "../built-ins/selection/edgeless-runtime";
import { BLOCK_CONTENT_SELECTOR, EDITOR_CONTROL_SELECTOR } from "../../constants";
import { groupParentByChild, outermostGroupId } from "./edgeless-geometry";
import { selectCardFrame } from "./edgeless-pointer-target";

const ROOT_SELECTOR = "[data-edgeless-root]";
const OBJECT_SELECTOR = "[data-edgeless-object-kind][data-edgeless-object-id]";
const HANDLE_SELECTOR = "[data-edgeless-resize-handle], [data-edgeless-rotation-handle]";
const RECTANGLE_CLASS = "edgeless-selection-rectangle";

/** Admits host object gestures while the independent canvas owns marquee mechanics. */
export class EdgelessSelectionController {
  readonly marquee: CanvasMarquee;
  private readonly releases: Array<() => void> = [];
  private pointerId: number | undefined;

  /**
   * Creates one host-styled marquee for this mounted occurrence.
   *
   * The host owns card admission and persisted group semantics. Canvas owns the
   * rectangle and captured gesture state; destruction removes its DOM node.
   *
   * @param root - Fixed mounted viewport receiving input.
   * @param elements - Borrowed group records, read once when a marquee crosses slop.
   * @param keyboard - Effective selection bindings for the occurrence.
   * @param selection - Canonical host selection reads and writes, without teardown access.
   */
  constructor(
    private readonly root: HTMLElement,
    private readonly elements: Pick<ReactPanelApi["elements"], "getElementNodes">,
    private readonly keyboard: Pick<ReactPanelApi["keyboard"], "list">,
    private readonly selection: Pick<EdgelessSelectionRuntime, "get" | "set" | "clear">,
  ) {
    const rectangle = root.ownerDocument.createElement("div");
    rectangle.className = RECTANGLE_CLASS;
    rectangle.dataset.edgelessSelectionRectangle = "true";
    this.marquee = new CanvasMarquee(rectangle, {
      /**
       * Captures canvas bounds and lifts child hits to their persisted outermost group.
       *
       * @returns Host selection identities paired with each child's captured bounds.
       */
      capture: () => {
        const canvas = CanvasViewport.forElement(this.root)?.canvas;
        if (!canvas) {
          return [];
        }
        const parents = groupParentByChild(this.elements.getElementNodes());
        return CanvasMarquee.snapshot(this.root, canvas).map((hit) => ({
          ...hit,
          id: outermostGroupId(hit.id, parents),
        }));
      },
      /**
       * Commits marquee identities to the panel's authoritative selection.
       *
       * @param ids - Distinct base and intersecting object identities.
       * @returns Host selection and its observers reflect this pointer sample.
       */
      select: (ids) => this.selection.set(ids),
    });
  }

  /**
   * Registers occurrence-scoped pointer input after the viewport commits.
   *
   * @param events - Borrowed host event registration, without attachment or teardown access.
   * @returns Cleanup removing all installed listeners and the owned marquee node.
   * @throws Rolls back acquired resources if any registration fails.
   */
  install(events: Pick<ReactPanelApi["events"], "register">): () => void {
    try {
      this.releases.push(
        events.register(
          {
            id: "edgeless.selection.pointer-start",
            type: "pointerdown",
            capture: true,
            mode: "edgeless",
          },
          ({ raw }) => this.start(raw),
        ),
      );
      this.releases.push(
        events.register(
          {
            id: "edgeless.selection.pointer-move",
            type: "pointermove",
            target: "window",
            mode: "edgeless",
            passive: false,
          },
          ({ raw }) => this.move(raw),
        ),
      );
      for (const type of ["pointerup", "pointercancel"] as const) {
        this.releases.push(
          events.register(
            { id: `edgeless.selection.${type}`, type, target: "window", mode: "edgeless" },
            ({ raw }) => (raw.pointerId === this.pointerId ? this.stop() : false),
          ),
        );
      }
      this.releases.push(
        events.register(
          { id: "edgeless.selection.lost-pointer", type: "lostpointercapture", mode: "edgeless" },
          ({ raw }) => (raw.pointerId === this.pointerId ? this.stop() : false),
        ),
      );
      return () => this.destroy();
    } catch (error) {
      try {
        this.destroy();
      } catch (cleanupError) {
        throw new AggregateError([error, cleanupError], "Edgeless selection setup failed");
      }
      throw error;
    }
  }

  /**
   * Removes this occurrence's marquee and releases its captured geometry.
   *
   * @returns Listeners and the owned rectangle are detached; repeated destruction is harmless.
   * @throws Aggregates failures after attempting every release.
   */
  destroy(): void {
    const errors: unknown[] = [];
    for (const release of [
      ...this.releases.splice(0).reverse(),
      () => this.stop(),
      () => this.marquee.destroy(),
    ]) {
      try {
        release();
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length) {
      throw new AggregateError(errors, "Edgeless selection cleanup failed");
    }
  }

  /**
   * Ends the marquee and releases its pointer when the gesture or surface ends.
   *
   * @returns False so subsequent event handlers may receive the event.
   * @throws If the browser cannot release an active pointer capture.
   */
  stop(): false {
    const pointerId = this.pointerId;
    this.pointerId = undefined;
    try {
      if (pointerId !== undefined && this.root.hasPointerCapture(pointerId)) {
        this.root.releasePointerCapture(pointerId);
      }
    } finally {
      this.marquee.stop();
    }
    return false;
  }

  /**
   * Selects host objects or begins a marquee when empty canvas admits the pointer.
   *
   * @param event - Native primary-button sample before block content handles it.
   * @returns Whether host object selection consumed the event.
   */
  private start(event: PointerEvent): boolean {
    const target = event.target;
    const root = this.root;
    if (this.pointerId !== undefined || event.button !== 0 || !(target instanceof Element)) {
      return false;
    }
    if (
      root.dataset.panningReady === "true" ||
      root.dataset.edgelessPanTool === "true" ||
      target.closest(HANDLE_SELECTOR)
    ) {
      return false;
    }
    const card = target.closest<HTMLElement>(ROOT_SELECTOR);
    const objectId = target.closest<HTMLElement>(OBJECT_SELECTOR)?.dataset.edgelessObjectId;
    const togglesSelection = isSelectionTogglePress(this.keyboard, event);
    // The selected card's border is a sibling of the card. Leave the press
    // available to the transform controls after releasing its block content.
    if (!togglesSelection && target.closest("[data-edgeless-card-controls]")) {
      selectCardFrame(root, this.selection, this.selection.get().items);
      return false;
    }
    if (objectId && !card) {
      this.selection.set(this.objectSelection(objectId, togglesSelection));
      root.ownerDocument.getSelection()?.removeAllRanges();
      if (togglesSelection) {
        event.stopPropagation();
      }
      return togglesSelection;
    }
    if (card) {
      return this.selectCard(card, target, togglesSelection);
    }
    if (target.closest("[data-edgeless-ui], .edgeless-drawing-capture[data-active]")) {
      return false;
    }
    root.focus({ preventScroll: true });
    if (!togglesSelection) {
      this.selection.clear();
    }
    // Capture keeps canvas input alive when the pointer crosses an iframe.
    this.root.setPointerCapture(event.pointerId);
    this.pointerId = event.pointerId;
    this.marquee.start(
      event.clientX,
      event.clientY,
      togglesSelection ? this.selection.get().items : [],
    );
    return true;
  }

  /**
   * Forwards movement from the captured pointer while reserving active pan gestures for the camera.
   *
   * @param event - Window pointer sample in client coordinates.
   * @returns Whether the marquee consumed this sample.
   */
  private move(event: PointerEvent): boolean {
    return (
      event.pointerId === this.pointerId &&
      this.root.dataset.panning !== "true" &&
      this.marquee.move(event.clientX, event.clientY)
    );
  }

  /**
   * Resolves a modifier toggle or retains an existing multi-object selection for a drag.
   *
   * @param id - Projected object selected by the host hit.
   * @param togglesSelection - Whether the additive selection modifier is held.
   * @returns The ordered object IDs to publish for this press.
   */
  private objectSelection(id: string, togglesSelection: boolean): readonly string[] {
    const current = this.selection.get().items;
    const exists = current.includes(id);
    if (togglesSelection) {
      return exists ? current.filter((item) => item !== id) : [...current, id];
    }
    return exists ? current : [id];
  }

  /**
   * Selects a card background while preserving native editable content and marked controls.
   *
   * @param card - Mounted root card that owns the hit.
   * @param target - Original pointer target used to identify editable content.
   * @param togglesSelection - Whether to toggle the card instead of replacing selection.
   * @returns Whether the card background consumed the click.
   */
  private selectCard(card: HTMLElement, target: Element, togglesSelection: boolean): boolean {
    if (this.isInteractive(target)) {
      return false;
    }
    const id = card.dataset.edgelessRoot;
    const items = id ? this.objectSelection(id, togglesSelection) : [];
    if (togglesSelection) {
      this.selection.set(items);
      this.root.ownerDocument.getSelection()?.removeAllRanges();
    } else {
      selectCardFrame(this.root, this.selection, items);
    }
    card.focus({ preventScroll: true });
    return true;
  }

  /**
   * Identifies controls that retain their normal interaction even with the selection modifier held.
   *
   * @param target - Event target under the pointer.
   * @returns True when the target is editable content or a marked control.
   */
  private isInteractive(target: Element): boolean {
    return Boolean(target.closest(`${BLOCK_CONTENT_SELECTOR}, ${EDITOR_CONTROL_SELECTOR}`));
  }
}
