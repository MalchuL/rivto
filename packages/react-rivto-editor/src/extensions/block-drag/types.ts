import type { EditorBlock as Block } from "@chulane/rivto";
import type { ReactNode } from "react";
import type {
  BlockDragTargetScope,
  BlockExternalDrop,
  ResolvedBlockDropTarget,
} from "@chulane/rivto-page";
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
  /**
   * Lets the host application consume a page drag released on its own UI.
   *
   * Called synchronously on a real pointer release that finds no accepted structural
   * destination and lands outside the source editor root and outside every
   * registered Rivto drop surface, such as another editor pane or canvas. Escape,
   * window blur, pointer cancellation and editor detachment never call it.
   * `selectedIds` lists the blocks the user dragged, from the structural selection
   * captured at gesture activation; `rootIds` contains the selected identities
   * that have no selected ancestor; `hit` is the element under the pointer, which
   * the host inspects to decide whether its
   * destination was hit. Returning true accepts the release: Rivto changes neither
   * hierarchy nor selection and leaves keyboard focus wherever the handler put it,
   * without restoring the editor's focus. Returning false declines the external
   * claim only: Rivto offers the same release to `dropOutsideTargets` for surfaces
   * registered inside this occurrence, which may still mutate the document (for
   * example canvas placement), and then restores focus to the editor root. Undefined
   * by default; must be a function.
   *
   * @param drop - Activation-time selection, hierarchy-normalized roots and release hit.
   * @returns True when the host consumed the release; false to decline the external claim.
   * @throws Handler failures propagate after drag cleanup and editor focus restoration.
   */
  readonly onExternalDrop?: (drop: BlockExternalDrop) => boolean;
}
