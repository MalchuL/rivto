import { BlockDropFeedback } from "./block-drop-feedback";
import { BlockDragSourceFeedback } from "./block-drag-source-feedback";
import { BLOCK_EDITOR_CLASSES } from "../../presentation/block-editor-classes";
import { BlockAutoScroll } from "../pointer/block-auto-scroll";
import { captureBlockPointer } from "../pointer/capture-block-pointer";
import type { BlockInputResult } from "../events/block-input-event";
import type { BlockEditorApi } from "../block-editor-api";
import type { BlockEditorBlocks, BlockEditorSelection } from "../../adapter/types";
import type { BlockEditorExtension } from "../extensions/types";
import type { BlockInputEvent } from "../events/block-input-event";
import type { BlockEditorEventsApi } from "../events/block-editor-events";
import { BlockSelectionRanges } from "../selection/block-selection-ranges";
import { DROP_SURFACE_ATTRIBUTE } from "./drop-surface-registry";
import type { BlockDropDestination, BlockDragTargetScope, ResolvedBlockDropTarget } from "./types";

/** Handle dragging claims input before ordinary selection and keyboard commands. */
const BLOCK_DRAG_INPUT_PRIORITY = 1000;

/** Detached read-only preview text supplied by the host, without editable renderers or subtrees. */
export interface BlockDragPreviewRow {
  readonly text: string;
  /** Relative outline depth within a captured root; zero denotes that root. */
  readonly depth: number;
}

/** Real pointer release outside every editor occurrence, offered to the host application. */
export interface BlockExternalDrop {
  /**
   * Blocks the user dragged, captured at gesture activation: the structural selection
   * in selection order, including selected descendants, when it contained the block
   * whose handle started the gesture; otherwise that block alone.
   */
  readonly selectedIds: readonly string[];
  /** Selected identities with no selected ancestor, captured in selection order. */
  readonly rootIds: readonly string[];
  /** Element under the release point, outside the source root and every registered drop surface. */
  readonly hit: Element;
}

/** Host-owned transactional move; Page never writes hierarchy directly. */
export interface BlockDragAdapter {
  /**
   * Offers an unclaimed pointer release to the host surface and reports acceptance.
   *
   * The drag controller calls this only for a pointerup with captured roots and
   * no accepted structural target. An implementation may mutate the document
   * before returning; this method is not a read-only eligibility check.
   *
   * @param ids - Captured block roots from the active drag gesture.
   * @param x - Release client X coordinate in CSS pixels.
   * @param y - Release client Y coordinate in CSS pixels.
   * @returns True when the host accepted the release; false when it did not.
   * @throws Propagates host mutation failures after gesture cleanup.
   */
  dropOutsideTargets?(ids: readonly string[], x: number, y: number): boolean;
  /**
   * Captures a bounded text preview once when a pointer gesture activates.
   *
   * Read only the requested prefix of visible addressed nodes; do not materialize
   * recursive snapshots or count omitted descendants. Omission keeps count-only feedback.
   *
   * @param ids - Captured source roots, including roots outside the mounted viewport.
   * @param limit - Positive maximum number of node reads and returned rows, currently four.
   * @returns Detached text rows in visible order; empty means no content preview.
   * @throws Host read failures cancel the gesture and propagate through event delivery.
   */
  getPreview?(ids: readonly string[], limit: number): readonly BlockDragPreviewRow[];

  /**
   * Checks current host constraints without mutating data or selection.
   *
   * Feedback uses this check for each resolved target. Commit must validate again
   * because permissions, sources and hierarchy may change during a gesture.
   *
   * @param ids - Captured roots, including selected blocks outside the viewport.
   * @param destination - Current actual parent and adjacent insertion neighbors.
   * @param scope - Receiving attachment for a foreign occurrence; omitted for local moves.
   * @returns Whether the current host state permits this grouped move.
   * @throws Propagates delegated validation failures.
   */
  canMove(
    ids: readonly string[],
    destination: BlockDropDestination,
    scope?: BlockDragTargetScope,
  ): boolean;

  /**
   * Validates and moves the captured roots together using current document state.
   *
   * Recheck access, source existence, nesting policy, cycles and destination
   * neighbors before writing. Invalid moves return false without partial writes.
   * Preserve subtree identities and publish structural selection in the new order.
   * The host owns transactions, undo and subscriber delivery.
   *
   * @param ids - Unique, canonically ordered roots captured at gesture start.
   * @param destination - Actual parent and optional adjacent insertion neighbors.
   * @param scope - Receiving attachment to revalidate; omitted for the source occurrence.
   * @returns Whether the move was accepted and committed synchronously.
   * @throws Delegated transaction failures; the gesture still releases its resources.
   */
  moveBlocks(
    ids: readonly string[],
    destination: BlockDropDestination,
    scope?: BlockDragTargetScope,
  ): boolean;
}

/** Geometry capability borrowed by a drag gesture; the host selects its layout resolver. */
export interface BlockDragTargets {
  /**
   * Resolves a live destination while excluding captured moving subtrees.
   *
   * @param x - Viewport X coordinate in CSS pixels.
   * @param y - Viewport Y coordinate in CSS pixels.
   * @param excluded - Captured moving roots, including unmounted selection.
   * @param hit - Uncaptured native target from pointer movement, omitted during pointer capture, scroll reconciliation and release so those paths resolve current geometry.
   * @returns Current target, or undefined when no eligible region is hit.
   */
  resolve(
    x: number,
    y: number,
    excluded: ReadonlySet<string>,
    hit?: Element,
  ): ResolvedBlockDropTarget | undefined;
}

/** Small read boundary used to normalize a captured structural selection. */
interface BlockDragSourceData {
  readonly blocks: Pick<BlockEditorBlocks, "getParentId">;
  readonly selection: Pick<BlockEditorSelection, "get">;
}

/** Activation-time selection and its hierarchy-normalized drag roots. */
interface CapturedBlockDragSources {
  readonly selectedIds: readonly string[];
  readonly rootIds: readonly string[];
  readonly rootIdSet: ReadonlySet<string>;
}

/** Structural outcome and the native release hit shared with external routing. */
interface BlockDragRelease {
  readonly target?: ResolvedBlockDropTarget;
  readonly hit?: Element;
}

/**
 * Captures the selected identities and removes identities with a selected ancestor.
 *
 * Partial text selection and an unselected handle drag only the active block. A
 * structural selection containing the active block keeps its unique selection order.
 * A singleton is already a root and performs no parent lookup. Larger selections
 * use the complete document hierarchy rather than mounted DOM.
 *
 * @param data - Host selection and actual parent lookup.
 * @param activeId - Identity whose handle started the gesture.
 * @returns One coherent activation snapshot and the root set used by geometry.
 */
function captureBlockDragSources(
  data: BlockDragSourceData,
  activeId: string,
): CapturedBlockDragSources {
  const selection = data.selection.get();
  const selectedIdSet = new Set(
    selection &&
      BlockSelectionRanges.isStructuralSelection(selection) &&
      selection.blocks.some(({ id }) => id === activeId)
      ? selection.blocks.map(({ id }) => id)
      : [activeId],
  );
  const selectedIds = [...selectedIdSet];
  if (selectedIds.length === 1) {
    return { selectedIds, rootIds: selectedIds, rootIdSet: selectedIdSet };
  }
  const rootIds = selectedIds.filter((id) => {
    let parent = data.blocks.getParentId(id);
    while (parent) {
      if (selectedIdSet.has(parent)) {
        return false;
      }
      parent = data.blocks.getParentId(parent);
    }
    return true;
  });
  const rootIdSet = rootIds.length === selectedIds.length ? selectedIdSet : new Set(rootIds);
  return { selectedIds, rootIds, rootIdSet };
}

/** Selects roots without walking descendants or depending on mounted blocks. */
export class BlockDragSources {
  /**
   * Removes selected descendants while retaining canonical selection order.
   *
   * Partial text selection and an unselected handle drag only the active block.
   * Selected roots with different parents remain one group.
   *
   * @param data - Host selection and actual parent lookup.
   * @param activeId - Identity whose handle started the gesture.
   * @returns Captured unique roots. Singletons need no parent lookup; grouped
   * lookups are independent of the viewport.
   */
  static get(data: BlockDragSourceData, activeId: string): readonly string[] {
    return captureBlockDragSources(data, activeId).rootIds;
  }
}

/** Dependencies borrowed by one installation, excluding registry and editor teardown. */
interface BlockDragHost {
  readonly adapter: BlockDragSourceData;
  readonly pointer: BlockEditorApi["pointer"];
  readonly events: Pick<BlockEditorEventsApi, "register" | "observe" | "onDetach">;
}

/** Pointer state survives source unmount; DOM feedback never renders block subtrees. */
interface BlockDragGesture {
  readonly root: HTMLElement;
  readonly pointerId: number;
  readonly activeId: string;
  readonly startX: number;
  readonly startY: number;
  x: number;
  y: number;
  sources?: CapturedBlockDragSources;
  preview?: HTMLElement;
  readonly feedback: BlockDropFeedback;
  readonly sourceFeedback: BlockDragSourceFeedback;
  stopTargetDetach?: () => void;
  target?: ResolvedBlockDropTarget;
  readonly releasePointer: () => void;
  autoScroll?: BlockAutoScroll;
}

/** Installs optional handle dragging without adding a mandatory controller manager. */
export class BlockDragExtension implements BlockEditorExtension {
  /**
   * Captures the host mutation boundary for each independently owned installation.
   *
   * @param adapter - Host operation; no document or panel backlink is required.
   * @param targets - Optional layout resolver; omission uses explicit editor drop regions.
   * @param activationDistance - CSS pixels before dragging activates; defaults to four.
   * @param onExternalDrop - Optional host callback for real releases outside editor occurrences.
   */
  constructor(
    private readonly adapter: BlockDragAdapter,
    private readonly targets?: BlockDragTargets,
    private readonly activationDistance = 4,
    private readonly onExternalDrop?: (drop: BlockExternalDrop) => boolean,
  ) {}

  /**
   * Creates a gesture runtime and captures its event registrations in extension setup.
   *
   * @param editor - Borrowed editor; native registrations survive view remount.
   * @returns Disposer cancelling active feedback before registered listeners are released.
   */
  setup(editor: BlockEditorApi): () => void {
    const runtime = new BlockDragController(
      editor,
      this.adapter,
      this.targets ?? editor.dropTargets,
      this.activationDistance,
      this.onExternalDrop,
    );
    runtime.install();
    return () => runtime.cancel();
  }
}

/** Owns one handle gesture and cancels it on view loss or extension disposal. */
class BlockDragController {
  private static sequence = 0;
  private gesture: BlockDragGesture | undefined;
  private readonly prefix = `block-drag-${++BlockDragController.sequence}`;

  /**
   * Borrows addressed reads, native events, hit testing and host commit only.
   *
   * @param editor - Capabilities used for this installation's lifetime.
   * @param adapter - Validating host mutation operation.
   * @param targets - Borrowed layout hit testing for this installation.
   * @param activationDistance - CSS pixel movement required to activate.
   * @param onExternalDrop - Optional host callback owned by this gesture installation.
   */
  constructor(
    private readonly editor: BlockDragHost,
    private readonly adapter: BlockDragAdapter,
    private readonly targets: BlockDragTargets,
    private readonly activationDistance: number,
    private readonly onExternalDrop?: (drop: BlockExternalDrop) => boolean,
  ) {}

  /**
   * Registers handle input ahead of selection and releases gestures on detach.
   *
   * @returns Synchronous registrations are captured by extension setup.
   */
  install(): void {
    this.editor.events.register(
      `${this.prefix}.down`,
      { type: "pointerdown", priority: BLOCK_DRAG_INPUT_PRIORITY, scope: "block" },
      (event) => this.start(event),
    );
    this.editor.events.register(
      `${this.prefix}.move`,
      { type: "pointermove", target: "window", priority: BLOCK_DRAG_INPUT_PRIORITY },
      (event) => this.move(event.raw),
    );
    this.editor.events.register(
      `${this.prefix}.up`,
      { type: "pointerup", target: "window", capture: true, priority: BLOCK_DRAG_INPUT_PRIORITY },
      (event) => this.finish(event.raw),
    );
    this.editor.events.observe(
      `${this.prefix}.cancel`,
      { type: "pointercancel", target: "window", priority: BLOCK_DRAG_INPUT_PRIORITY },
      (event) => {
        if (event.raw.pointerId === this.gesture?.pointerId) {
          this.cancel();
        }
      },
    );
    this.editor.events.observe(
      `${this.prefix}.lost-capture`,
      {
        type: "lostpointercapture",
        target: "window",
        capture: true,
        priority: BLOCK_DRAG_INPUT_PRIORITY,
      },
      ({ raw }) => {
        const gesture = this.gesture;
        // Transferring capture to the root also emits lostpointercapture on the handle.
        if (
          raw.pointerId === gesture?.pointerId &&
          !gesture.root.hasPointerCapture?.(raw.pointerId)
        ) {
          // An implicit release can arrive after pointerup was lost to another window.
          if ((raw.buttons & 1) === 0) {
            this.finish(raw);
          } else {
            this.cancel();
          }
        }
      },
    );
    this.editor.events.register(
      `${this.prefix}.escape`,
      { type: "keydown", target: "window", priority: BLOCK_DRAG_INPUT_PRIORITY },
      (event) => {
        if (this.gesture && event.raw.key === "Escape") {
          event.raw.preventDefault();
          this.cancel();
          return "handled";
        }
        return "continue";
      },
    );
    this.editor.events.observe(
      `${this.prefix}.blur`,
      { type: "blur", target: "window", priority: BLOCK_DRAG_INPUT_PRIORITY },
      () => this.cancel(),
    );
    this.editor.events.observe(
      `${this.prefix}.scroll`,
      { type: "scroll", target: "window", capture: true, priority: BLOCK_DRAG_INPUT_PRIORITY },
      () => {
        if (this.gesture?.sources) {
          this.resolve(this.gesture);
        }
      },
    );
    this.editor.events.onDetach(() => this.cancel());
  }

  /**
   * Removes feedback and scheduled work without modifying document or selection.
   *
   * The document cursor marker is released after the last active preview is removed,
   * so another occurrence's simultaneous gesture retains its cursor and hover styles.
   *
   * @returns Every gesture resource has been offered cleanup; repeated cancellation is harmless.
   * @throws AggregateError after attempting all cleanup operations if any fail.
   */
  cancel(): void {
    const gesture = this.gesture;
    this.gesture = undefined;
    if (!gesture) {
      return;
    }
    const errors: unknown[] = [];
    for (const release of [
      () => gesture.autoScroll?.stop(),
      gesture.releasePointer,
      () => {
        if (gesture.root.hasPointerCapture?.(gesture.pointerId)) {
          gesture.root.releasePointerCapture(gesture.pointerId);
        }
      },
      () => gesture.stopTargetDetach?.(),
      () => gesture.feedback.clear(),
      () => gesture.sourceFeedback.clear(),
      () => gesture.preview?.remove(),
      () => {
        const document = gesture.root.ownerDocument;
        if (!document.querySelector(".rivto-block-drag-preview")) {
          document.documentElement.removeAttribute("data-block-drag-active");
        }
      },
    ]) {
      try {
        release();
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length) {
      throw new AggregateError(errors, "Block drag cleanup failed");
    }
  }

  /**
   * Cancels a failed gesture without replacing the original delivery failure.
   *
   * @param error - Selection, geometry or permission failure that aborted delivery.
   * @returns Never returns; the original error remains observable.
   * @throws The original error, or AggregateError containing it and cleanup failures.
   */
  private cancelAfterFailure(error: unknown): never {
    try {
      this.cancel();
    } catch (cleanupError) {
      throw new AggregateError([error, cleanupError], "Block drag failed during cleanup");
    }
    throw error;
  }

  /**
   * Reserves a primary pointer from an explicitly marked handle in this occurrence.
   *
   * @param event - Normalized pointer input with nearest block identity.
   * @returns "handled" when the handle acquires pointer ownership; otherwise "continue".
   */
  private start(event: BlockInputEvent<"pointerdown">): BlockInputResult {
    const target = event.raw.target;
    const ElementType = event.root.ownerDocument.defaultView!.Element;
    if (
      event.raw.button !== 0 ||
      !event.raw.isPrimary ||
      !event.blockId ||
      !event.blockElement ||
      !(target instanceof ElementType) ||
      !target.closest("[data-block-drag-handle]")
    ) {
      return "continue";
    }
    this.cancel();
    const releasePointer = captureBlockPointer(this.editor.pointer, target, event.raw);
    if (!releasePointer) {
      return "continue";
    }
    event.raw.preventDefault();
    this.gesture = {
      releasePointer,
      root: event.root,
      feedback: new BlockDropFeedback(event.root),
      sourceFeedback: new BlockDragSourceFeedback(event.root, event.blockElement),
      pointerId: event.raw.pointerId,
      activeId: event.blockId,
      startX: event.raw.clientX,
      startY: event.raw.clientY,
      x: event.raw.clientX,
      y: event.raw.clientY,
    };
    return "handled";
  }

  /**
   * Activates after four CSS pixels and updates only bounded DOM feedback.
   *
   * On activation the editor root takes capture from the press target so
   * windowing can unmount the source handle without interrupting the drag.
   *
   * Losing the primary button completes the last displayed target when pointerup
   * was unavailable. Coordinates from movement after release never retarget it.
   * A last held position without an eligible target finishes without a move.
   *
   * @param event - Window pointer event; unrelated pointers are ignored.
   * @returns "handled" for movement of the active pointer; otherwise "continue".
   * @throws Activation, target or host completion failures after cleanup; concurrent failures are aggregated.
   */
  private move(event: PointerEvent): BlockInputResult {
    const gesture = this.gesture;
    if (!gesture || event.pointerId !== gesture.pointerId) {
      return "continue";
    }
    if ((event.buttons & 1) === 0) {
      return this.finish(event);
    }
    try {
      gesture.x = event.clientX;
      gesture.y = event.clientY;
      const activating = !gesture.sources;
      if (activating) {
        if (
          Math.hypot(gesture.x - gesture.startX, gesture.y - gesture.startY) <
          this.activationDistance
        ) {
          return "handled";
        }
        gesture.sources = captureBlockDragSources(this.editor.adapter, gesture.activeId);
      }
      event.preventDefault();
      const hit = this.movementHit(event, gesture.root);
      if (activating && event.isTrusted) {
        gesture.root.setPointerCapture(event.pointerId);
      }
      // Scroll preflight reads styles and geometry before feedback changes the DOM.
      this.schedule(gesture, hit);
      this.resolve(gesture, hit);
    } catch (error) {
      this.cancelAfterFailure(error);
    }
    return "handled";
  }

  /**
   * Completes a real or inferred pointer release through one validating host transaction.
   *
   * A pointerup reads current geometry. Earlier pointerup handlers may release
   * capture, so hasPointerCapture can already be false while this event still
   * targets the capturing element. That native target cannot authorize a drop.
   * Movement keeps its native-hit optimization; release requests fresh geometry.
   * Window capture completes this operation before descendant controls can stop
   * release propagation. Later released-button movement sees no active gesture.
   * Native handle clicks continue through their ordinary browser delivery.
   * A released-button move instead completes the last displayed target after a
   * live permission check. Its later coordinates cannot alter that destination;
   * Escape, blur, pointercancel and detach still cancel without committing.
   * A pointerup without a structural target is first offered to the host as an
   * external drop when it lands outside every editor occurrence; an accepted
   * external drop skips focus restoration. Otherwise it is offered to surfaces
   * inside this occurrence, and the editor root regains focus.
   *
   * @param event - Pointer-up, capture loss after release, or first movement with the button released.
   * @returns "handled" for release of a pending or active gesture; otherwise "continue".
   * @throws Host failures propagate after attempting every cleanup and focus restoration;
   * concurrent failures are reported together in an AggregateError.
   */
  private finish(event: PointerEvent): BlockInputResult {
    const gesture = this.gesture;
    if (!gesture || gesture.pointerId !== event.pointerId) {
      return "continue";
    }
    const errors: unknown[] = [];
    let focusRoot: HTMLElement | undefined = gesture.root;
    try {
      const release = this.releaseTarget(gesture, event);
      if (release.target && gesture.sources) {
        if (
          this.adapter.moveBlocks(
            gesture.sources.rootIds,
            release.target.destination,
            release.target.scope,
          )
        ) {
          focusRoot = release.target.scope?.root ?? gesture.root;
        }
      } else if (gesture.sources && release.target === undefined && event.type === "pointerup") {
        if (this.dropOutsideEditor(gesture.root, gesture.sources, release.hit)) {
          // The host destination keeps whatever focus it took during the drop.
          focusRoot = undefined;
        } else {
          this.adapter.dropOutsideTargets?.(gesture.sources.rootIds, event.clientX, event.clientY);
        }
      }
    } catch (error) {
      errors.push(error);
    }
    try {
      this.cancel();
    } catch (error) {
      errors.push(error);
    }
    try {
      if (gesture.sources && focusRoot?.isConnected) {
        focusRoot.focus({ preventScroll: true });
      }
    } catch (error) {
      errors.push(error);
    }
    if (errors.length === 1) {
      throw errors[0];
    }
    if (errors.length > 1) {
      throw new AggregateError(errors, "Block drag completion failed");
    }
    return "handled";
  }

  /**
   * Offers an actual release outside every editor occurrence to the host application.
   *
   * The release hit is shared with structural resolution so routing reads native
   * geometry once. A hit inside the source root or inside any marked drop surface,
   * including another editor's chrome or an invalid gap there, is not external and
   * is never offered. Hierarchy and selection are not read or changed here.
   *
   * @param root - Exact source occurrence that owns the active gesture.
   * @param sources - Activation-time selection and its hierarchy-normalized roots.
   * @param hit - Release hit already used by structural geometry.
   * @returns True only when the host accepted the release; false without a host
   * handler, captured roots, hit, or for a hit owned by an editor occurrence.
   * @throws Propagates host handler failures to completion cleanup.
   */
  private dropOutsideEditor(
    root: HTMLElement,
    sources: CapturedBlockDragSources,
    hit: Element | undefined,
  ): boolean {
    if (!this.onExternalDrop) {
      return false;
    }
    if (!hit || root.contains(hit) || hit.closest(`[${DROP_SURFACE_ATTRIBUTE}]`)) {
      return false;
    }
    return (
      this.onExternalDrop({ selectedIds: sources.selectedIds, rootIds: sources.rootIds, hit }) ===
      true
    );
  }

  /**
   * Resolves an actual release or revalidates the last displayed target after a lost release.
   *
   * Only pointerup coordinates describe the release location. A move with no
   * primary button arrives after release, so its coordinates cannot select a new
   * destination. Pending gestures and revoked cached targets do not move blocks.
   * Actual release updates the gesture coordinates and feedback during resolution;
   * inferred release reads the captured target without moving its visual frame.
   *
   * @param gesture - Captured sources and the last held pointer target.
   * @param event - Pointer-up or the capture-loss or movement event that inferred release.
   * @returns Current permitted target and real release hit, or an empty result for
   * pending, neutral or rejected inferred gestures.
   * @throws Propagates delegated geometry and permission failures to completion cleanup.
   */
  private releaseTarget(gesture: BlockDragGesture, event: PointerEvent): BlockDragRelease {
    if (!gesture.sources) {
      return {};
    }
    if (event.type === "pointerup") {
      gesture.x = event.clientX;
      gesture.y = event.clientY;
      // Do not pass pointerup.target: earlier release handlers can clear capture
      // while this event still targets the capture element. Treating that element
      // as the destination can reject a valid drop or resolve a different placement.
      // Hit-test once and share the release hit with structural and external routing.
      const hit = gesture.root.ownerDocument.elementFromPoint?.(event.clientX, event.clientY);
      this.resolve(gesture, hit ?? undefined);
      return { target: gesture.target, hit: hit ?? undefined };
    }
    const target = gesture.target;
    if (target && this.adapter.canMove(gesture.sources.rootIds, target.destination, target.scope)) {
      return { target };
    }
    return {};
  }

  /**
   * Resolves the hit shared by drop geometry and auto-scroll for this move.
   *
   * Pointer capture redirects delivery to the capturing element, so hit-test the
   * coordinates once when capture is active. A connected uncaptured target can be used
   * directly. Scroll reconciliation and release still hit-test geometry afresh.
   * No hit survives into another input event, including release after pointer
   * capture has already been cleared.
   *
   * @param event - Current pointer movement event, before release-time capture cleanup.
   * @param root - Gesture attachment supplying the correct DOM realm.
   * @returns Element under the pointer, or undefined when no DOM hit is available.
   */
  private movementHit(event: PointerEvent, root: HTMLElement): Element | undefined {
    const document = root.ownerDocument;
    const ElementType = document.defaultView!.Element;
    if (
      event.target instanceof ElementType &&
      event.target.isConnected &&
      !event.target.hasPointerCapture?.(event.pointerId)
    ) {
      return event.target;
    }
    return document.elementFromPoint?.(event.clientX, event.clientY) ?? undefined;
  }

  /**
   * Resolves mounted targets and rejects a parent inside a captured source subtree.
   *
   * @param gesture - Active captured roots and latest viewport coordinates.
   * @param hit - Current element under the pointer; omitted when geometry must be re-read.
   * @returns Target highlight and count preview reflect the current permitted hit.
   * @throws Target or permission failures propagate after gesture resources are released.
   */
  private resolve(gesture: BlockDragGesture, hit?: Element): void {
    try {
      let target = this.targets.resolve(
        gesture.x,
        gesture.y,
        gesture.sources?.rootIdSet ?? new Set(),
        hit,
      );
      if (
        target?.scope &&
        (!target.scope.root.isConnected ||
          target.scope.root.ownerDocument !== gesture.root.ownerDocument ||
          !target.scope.root.contains(target.element))
      ) {
        target = undefined;
      }
      let parent: string | null | undefined = target?.scope
        ? undefined
        : target?.destination.parentId;
      while (parent) {
        if (gesture.sources?.rootIdSet.has(parent)) {
          target = undefined;
          break;
        }
        parent = this.editor.adapter.blocks.getParentId(parent);
      }
      if (
        target &&
        gesture.sources &&
        !this.adapter.canMove(gesture.sources.rootIds, target.destination, target.scope)
      ) {
        target = undefined;
      }
      if (gesture.target?.scope !== target?.scope) {
        gesture.stopTargetDetach?.();
        gesture.stopTargetDetach = target?.scope?.onDetach(() => this.cancel());
        if (this.gesture !== gesture) {
          gesture.stopTargetDetach?.();
          return;
        }
      }
      gesture.target = target;
      gesture.feedback.update(target);
      // Resolve native geometry before inserting feedback: adding the preview can
      // invalidate hit-test data for the whole mounted document.
      if (!gesture.preview && gesture.sources) {
        gesture.sourceFeedback.show(gesture.sources.rootIds);
        this.createPreview(gesture, gesture.sources.rootIds);
      }
      if (gesture.preview) {
        gesture.preview.style.transform = `translate3d(${gesture.x + 12}px, ${gesture.y + 12}px, 0)`;
      }
    } catch (error) {
      this.cancelAfterFailure(error);
    }
  }

  /* <NO-COMMIT>
   * При переносе из Page в боковую заметку изображение захваченных строк должно
   * быть видно и поверх принимающей панели. Обычный z-index внутри исходной
   * панели ограничен её контекстом наложения.
   * </NO-COMMIT> */
  /**
   * Creates non-interactive text feedback once, after target geometry has been read.
   *
   * The host bounds model reads. Page independently caps DOM rows, displayed text
   * and indentation; native textContent keeps markup inert. A document marker fixes
   * the cursor and suppresses handle hover until cleanup. Movement changes only
   * the outer transform and never asks the host for another snapshot. A manual
   * popover promotes this live, theme-scoped node without modal focus or dismissal.
   *
   * @param gesture - Owner responsible for removing the preview on every exit path.
   * @param ids - Captured canonical source roots used for the group count.
   * @returns At most four content rows and the source-root count are mounted.
   * @throws Host preview reads or DOM creation failures propagate to gesture cleanup.
   */
  private createPreview(gesture: BlockDragGesture, ids: readonly string[]): void {
    const rows = this.adapter.getPreview?.(ids, 4) ?? [];
    const document = gesture.root.ownerDocument;
    const preview = document.createElement("div");
    gesture.preview = preview;
    preview.className = "rivto-block-drag-preview";
    preview.textContent = `${ids.length} blocks`;
    for (const row of rows.slice(0, 4)) {
      const content = document.createElement("div");
      content.className = BLOCK_EDITOR_CLASSES.dragPreviewRow;
      content.textContent = row.text.slice(0, 240);
      content.style.marginInlineStart = `${Math.max(0, Math.min(3, row.depth)) * 12}px`;
      preview.append(content);
    }
    gesture.root.append(preview);
    /* <NO-COMMIT>
     * Сначала добавляем превью в корень источника, чтобы оно унаследовало тему.
     * При наличии Popover API тот же узел поднимаем в верхний слой в режиме
     * manual. Без этого API он останется обычным потомком корня.
     * </NO-COMMIT> */
    if (typeof preview.showPopover === "function") {
      preview.popover = "manual";
      preview.showPopover();
    }
    document.documentElement.setAttribute("data-block-drag-active", "");
  }

  /**
   * Scrolls nested containers and the window near their edges, then resolves moved targets.
   *
   * @param gesture - Current gesture; cancellation prevents further scheduling.
   * @param hit - Current element under the pointer, used only to skip unnecessary scroll frames.
   * @returns At most one scroll frame is pending; no selected subtree is traversed per frame.
   */
  private schedule(gesture: BlockDragGesture, hit?: Element): void {
    if (!gesture.autoScroll) {
      gesture.autoScroll = new BlockAutoScroll(gesture.root, () => this.resolve(gesture));
    }
    gesture.autoScroll.update(gesture, hit);
  }
}
