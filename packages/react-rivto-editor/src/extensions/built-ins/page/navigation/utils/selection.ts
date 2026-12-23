import { BlockSelectionEndpoints } from "@chulane/rivto-page";
import { findPanelElements } from "../../../../../panels/panel-dom";
/**
 * Shared selection and focus operations for page navigation registrations.
 *
 * @module
 */
import {
  assertBlockRangeEndpoints,
  createCaretSelection,
  type EditorPosition,
  type DocumentEditorAPI,
  type Selection,
} from "@chulane/rivto";
import {
  BLOCK_CONTENT_SELECTOR,
  BLOCK_ID_ATTRIBUTE,
  BLOCK_ID_SELECTOR,
  PAGE_EDITOR_ROOT_SELECTOR,
} from "../../../../../constants";
import type { ReactPanelApi } from "../../../../../panels/types";
import { focusBlock } from "../../../../../managers";
import { PageNavigationController } from "../../../../../surfaces/page/page-navigation-controller";
import { pageEntries } from "./outline";
import { navigationOutlineBlocks } from "./scope";
import type { VerticalDirection } from "./types";

export type { VerticalDirection } from "./types";

/**
 * Reads the live DOM selection before the portable fallback.
 *
 * @param selectionManager - React selection capability.
 * @returns Current selection when present.
 */
export function currentNavigationSelection(
  selectionManager: Pick<ReactPanelApi["selection"], "readDOM" | "get">,
): Selection | undefined {
  return selectionManager.readDOM() ?? selectionManager.get();
}

/**
 * Publishes and focuses one caret position.
 *
 * @param root - Active editor root.
 * @param reactPanel - Owning editor view.
 * @param position - Target portable position.
 * @returns No value.
 */
export function setNavigationCaret(
  root: HTMLElement,
  reactPanel: ReactPanelApi,
  position: EditorPosition,
): void {
  reactPanel.selection.set(createCaretSelection(position.blockId, position.offset));
  focusBlock(root, position.blockId, position.offset);
}

/**
 * Resolves the document-order edge of a text selection.
 *
 * @param reactPanel - Owning editor view.
 * @param editor - Core editor API.
 * @param selection - Text-like portable selection.
 * @param edge - Requested logical edge.
 * @returns Position at that edge.
 */
export function textSelectionEdge(
  reactPanel: ReactPanelApi,
  editor: ReactPanelApi | DocumentEditorAPI,
  selection: Selection,
  edge: "start" | "end",
): EditorPosition {
  const documentEditor = "editor" in editor ? editor.document : editor;
  assertBlockRangeEndpoints(selection);
  const lengthOf = (id: string) => documentEditor.blocks.getBlockNode(id)?.content.length ?? 0;
  const ends = BlockSelectionEndpoints.resolve(selection, lengthOf);
  if (!ends) {
    return { blockId: selection.focusBlockId, offset: 0 };
  }
  const root = reactPanel.getRoot();
  const displayed = root ? PageNavigationController.getForElement(root)?.selection : undefined;
  const ids =
    displayed?.getSelectableBlockIds() ??
    pageEntries(
      navigationOutlineBlocks(editor, selection.focusBlockId),
      null,
      false,
      // Order text-selection endpoints using the same visible outline as keyboard navigation.
      (block) => !reactPanel.editor.blockBehaviors.childrenVisible(block),
    ).map(({ block }) => block.id);
  const anchorIndex = ids.indexOf(ends.anchor.blockId);
  const headIndex = ids.indexOf(ends.head.blockId);
  const forward =
    anchorIndex < headIndex ||
    (anchorIndex === headIndex && ends.anchor.offset <= ends.head.offset);
  const start = forward ? ends.anchor : ends.head;
  const stop = forward ? ends.head : ends.anchor;
  return edge === "start" ? start : stop;
}

/**
 * Moves a boundary caret to the adjacent page editor in DOM order.
 *
 * Embedded editors and side columns stay local. Exclude them from both ends
 * of the move so the caret skips notes when crossing a journal boundary.
 *
 * @param root - Active editor root.
 * @param direction - Adjacent editor direction.
 * @returns Whether another editor accepted focus.
 */
export function focusAdjacentEditor(root: HTMLElement, direction: VerticalDirection): boolean {
  // A subtree editor is contained by another page, not the next journal page.
  const roots = Array.from(
    root.ownerDocument.querySelectorAll<HTMLElement>(PAGE_EDITOR_ROOT_SELECTOR),
  ).filter((candidate) => {
    if (candidate.parentElement?.closest(PAGE_EDITOR_ROOT_SELECTOR)) {
      return false;
    }
    // EditorSides renders columns beside the main content, even with a custom bridge.
    return !candidate.closest("[data-side-layout] > :not([data-side-layout-content])");
  });
  const index = roots.indexOf(root);
  if (index < 0) {
    return false;
  }
  const adjacent = roots[index + (direction === "up" ? -1 : 1)];
  if (!adjacent) {
    return false;
  }
  PageNavigationController.getForElement(adjacent)?.mountFirstOrLastBlock(
    direction === "up" ? -1 : 1,
  );
  // Skip editors inside the adjacent container when looking for the next caret position.
  const blocks = findPanelElements(adjacent, BLOCK_ID_SELECTOR);
  if (direction === "up") {
    blocks.reverse();
  }
  let focused = false;
  for (const block of blocks) {
    const content = Array.from(block.querySelectorAll<HTMLElement>(BLOCK_CONTENT_SELECTOR)).find(
      (candidate) => candidate.closest(BLOCK_ID_SELECTOR) === block,
    );
    const blockId = block.getAttribute(BLOCK_ID_ATTRIBUTE);
    if (blockId && content) {
      focused = focusBlock(
        adjacent,
        blockId,
        direction === "up" ? (content.textContent?.length ?? 0) : 0,
      );
      break;
    }
  }
  return focused;
}

/**
 * Focuses one structural block selection without creating a DOM range.
 *
 * @param root - Active editor root.
 * @param blockId - Focus block identifier.
 * @returns No value.
 */
export function focusBlockSelection(root: HTMLElement, blockId: string): void {
  PageNavigationController.getForElement(root)?.mountBlocks([blockId]);
  root.ownerDocument.getSelection()?.removeAllRanges();
  root.focus({ preventScroll: true });
  root
    .querySelector<HTMLElement>(`[${BLOCK_ID_ATTRIBUTE}="${CSS.escape(blockId)}"]`)
    ?.scrollIntoView({ block: "nearest" });
}
