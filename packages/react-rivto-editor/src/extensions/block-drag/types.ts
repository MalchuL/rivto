import type { EditorBlock as Block } from "@chulane/rivto";
import type { ReactNode } from "react";
import type { BlockDragTargetScope, ResolvedBlockDropTarget } from "@chulane/rivto-page";
import type { BlockDragOperations } from "./block-drag-operations";

/** Live receiving attachment using canonical Page geometry in either surface. */
export interface CrossDocumentPageRootController extends BlockDragTargetScope {
  readonly reactPanel: BlockDragOperations;
  readonly root: HTMLElement;
  /** Host-declared logical document shown by this attachment; undefined compares model objects only. */
  readonly documentIdentity?: string;
  /**
   * Resolves native receiving geometry and semantic policy for another source occurrence.
   *
   * @param x - Viewport pointer X in CSS pixels.
   * @param y - Viewport pointer Y in CSS pixels.
   * @param sources - Live detached source roots, including selected subtrees not mounted.
   * @param excluded - Captured source roots removed from receiving neighbors. The source
   * passes them only when it shares this attachment's document; otherwise the set is empty.
   * @param nativeHit - Optional current hit; omitted when the receiver must hit-test afresh.
   * @returns Current canonical destination and feedback, or null outside an eligible destination.
   */
  resolvePlacement: (
    x: number,
    y: number,
    sources: readonly Block[],
    excluded: ReadonlySet<string>,
    nativeHit?: Element,
  ) => ResolvedBlockDropTarget | null;
}

/** Properties for the page drag-and-drop boundary. */
export interface PageDragExtensionOptions {
  readonly children: ReactNode;
  readonly activationDistance?: number;
  /**
   * Stable identity of the logical document shown by this editor, declared by the host.
   *
   * Views whose model objects differ but declare the same identity are replicas of
   * one document: dragging between them moves blocks in place, preserves block IDs
   * and applies own-selection and ancestor rejection across both views. Views with
   * different or missing identities keep cross-document transfer semantics, unless
   * they share one model object. Undefined by default; must be a non-empty string.
   */
  readonly documentIdentity?: string;
}
