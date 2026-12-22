import { BLOCK_EDITOR_CLASSES } from "../../presentation/block-editor-classes";
import type { BlockDropIndicator, ResolvedBlockDropTarget } from "./types";

/** Owns one occurrence's inert insertion line and current target outline. */
export class BlockDropFeedback {
  private target: HTMLElement | undefined;
  private line: HTMLElement | undefined;

  /**
   * Borrows the mounted root used to display viewport-positioned feedback.
   *
   * This root is the local fallback when a target has no foreign receiving scope.
   * The caller still owns cleanup of the single retained line before releasing it.
   *
   * @param root - Local feedback attachment used for unscoped targets.
   */
  constructor(private readonly root: HTMLElement) {}

  /**
   * Displays geometry already validated and measured by the gesture owner.
   *
   * Geometry was already read before these feedback writes. The line never receives
   * input, participates in model selection, or measures mounted blocks independently.
   * Boundary geometry keeps its insertion line, including an inside destination
   * proposed by an indented edge or gap. Body/background inside regions have no
   * line and outline their receiving hierarchy. No model or geometry reads occur here.
   * Undefined targets hide the retained line and release the old outline.
   * Scoped insertion lines move into the receiving attachment to inherit its
   * theme. A line left in the source stacking context can paint behind the target.
   * The resolver supplies the complete receiving hierarchy as outlineElement,
   * so header and child-list backgrounds share their declared hierarchy frame.
   * Without an explicit outline element the region's own anchor is painted.
   * Feedback never searches ancestors, compares IDs or infers editor ownership.
   *
   * @param target - Permitted current target, or undefined when none is available.
   * @returns Feedback reflects the supplied target until the next update or clear.
   * @throws DOM write failures; the owner must still attempt clear.
   */
  update(target?: ResolvedBlockDropTarget): void {
    const outline = target?.destination.kind === "inside" && !target.indicator;
    const element = outline ? (target.outlineElement ?? target.element) : target?.element;
    if (this.target !== element) {
      this.target?.removeAttribute("data-block-drop-active");
    }
    this.target = element;
    // Only cross-editor drops carry a scope. Local drops use the source editor's root.
    this.updateLine(target?.indicator, target?.scope?.root ?? this.root);
    if (target && element) {
      const value = outline ? "true" : "between";
      if (element.getAttribute("data-block-drop-active") !== value) {
        element.setAttribute("data-block-drop-active", value);
      }
    }
  }

  /**
   * Releases every owned feedback node and attribute, even if one DOM cleanup fails.
   *
   * @returns Feedback references are cleared; repeated cleanup is harmless.
   * @throws A cleanup failure, or AggregateError when several cleanup operations fail.
   */
  clear(): void {
    const target = this.target;
    const line = this.line;
    this.target = undefined;
    this.line = undefined;
    const errors: unknown[] = [];
    for (const release of [
      () => target?.removeAttribute("data-block-drop-active"),
      () => line?.remove(),
    ]) {
      try {
        release();
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length === 1) {
      throw errors[0];
    }
    if (errors.length > 1) {
      throw new AggregateError(errors, "Block drop feedback cleanup failed");
    }
  }

  /**
   * Updates one retained line without remeasuring its target.
   *
   * Resolvers supply a two-pixel geometry axis. CSS paints the configurable legacy
   * thickness around that same center, keeping layout-independent hit geometry.
   *
   * @param rect - Viewport rectangle, or undefined to hide the line.
   * @param root - Current receiving attachment whose stacking context paints the line.
   * @returns A pointer-transparent line is positioned or hidden for reuse by the next target.
   * @throws If the receiving DOM root rejects the line during attachment.
   */
  private updateLine(rect: BlockDropIndicator | undefined, root: HTMLElement): void {
    if (rect && !this.line) {
      this.line = root.ownerDocument.createElement("div");
      this.line.className = BLOCK_EDITOR_CLASSES.dropLine;
      this.line.setAttribute("aria-hidden", "true");
    }
    if (!this.line) {
      return;
    }
    this.line.hidden = !rect;
    if (rect) {
      if (this.line.parentElement !== root) {
        // append() moves the same DOM node from its previous parent without cloning it.
        // This keeps the line above the receiving editor's background.
        root.append(this.line);
      }
      this.line.dataset.axis = rect.height === 2 ? "horizontal" : "vertical";
      this.line.style.transform = `translate(${rect.left}px, ${rect.top}px)`;
      this.line.style.width =
        rect.height === 2 ? `${rect.width}px` : "var(--rivto-drop-indicator-thickness, 4px)";
      this.line.style.height =
        rect.height === 2 ? "var(--rivto-drop-indicator-thickness, 4px)" : `${rect.height}px`;
    }
  }
}
