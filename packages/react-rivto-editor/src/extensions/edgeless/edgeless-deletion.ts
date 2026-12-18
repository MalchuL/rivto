import { isStructuralSelection } from "@chulane/rivto";
import type { ReactPanelApi } from "../../panels/types";
import type { ReactEditorApi } from "../../editor/types";
import { blockIdsOf } from "../../elements/block-element-projection";
import { BUILTIN_KEYMAP, KEYBOARD_BINDING_IDS, isHTMLElementNode } from "../../managers";
import type { KeyboardEditorEvent } from "../../managers/keyboard/keyboard-editor-event";
import { getEdgelessRuntime } from "../built-ins/selection/edgeless-runtime";

/**
 * Removes selected descendants whose selected ancestor already owns them.
 *
 *
 * @param blocks - Parent lookup within the receiving panel.
 * @param blockIds - Selected blocks in their current selection order.
 * @returns Selected IDs remaining after descendant removal, in input order.
 */
function topLevelSelection(
  blocks: Pick<ReactPanelApi["blocks"], "getParentId">,
  blockIds: readonly string[],
): string[] {
  const selected = new Set(blockIds);
  return blockIds.filter((id) => {
    let parentId = blocks.getParentId(id);
    while (parentId) {
      if (selected.has(parentId)) {
        return false;
      }
      parentId = blocks.getParentId(parentId);
    }
    return true;
  });
}

/**
 * Registers deletion of selected blocks and canvas objects as a structural transaction.
 *
 * @param host - Supplies only shared keyboard registration; each dispatch supplies its receiving panel.
 * @returns The extension owns the deletion binding for its current activation.
 * @throws If the deletion binding cannot be registered.
 */
export function registerEdgelessDeletion(host: {
  readonly keyboard: Pick<ReactEditorApi["keyboard"], "register">;
}): void {
  host.keyboard.register(
    {
      id: KEYBOARD_BINDING_IDS.edgelessSelectionDelete,
      keys: BUILTIN_KEYMAP[KEYBOARD_BINDING_IDS.edgelessSelectionDelete],
      mode: "edgeless",
      when: ({ reactPanel, selection: coreSelection, raw: event }) => {
        const canvas = getEdgelessRuntime(reactPanel).snapshot();
        const hasCanvas = canvas.active && canvas.items.length > 0;
        if (!hasCanvas && !isStructuralSelection(coreSelection)) {
          return false;
        }
        const target = event.target;
        return (
          isHTMLElementNode(target) &&
          !target.isContentEditable &&
          !/^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(target.tagName)
        );
      },
    },
    deleteEdgelessSelection,
  );
}

/**
 * Deletes the receiving panel's selected canvas objects or structural blocks.
 *
 * A visual command can handle all object types. Without it, removing a selection
 * containing cards batches their blocks and selected elements in one transaction.
 * Structural-only selection uses the panel's normal deletion operation.
 *
 * @param event - Keyboard event scoped to the receiving panel and root.
 * @returns True when the command or structural deletion consumes the event and restores focus.
 * @throws If the delegated deletion or document mutation fails.
 */
function deleteEdgelessSelection({ reactPanel, root }: KeyboardEditorEvent): boolean {
  const selection = getEdgelessRuntime(reactPanel);
  const canvas = selection.snapshot();
  const hasCanvas = canvas.active && canvas.items.length > 0;
  const { blocks, elements } = reactPanel;
  const { commands } = reactPanel.document;
  if (hasCanvas && commands.has("edgeless.visual.delete")) {
    commands.execute("edgeless.visual.delete", { reactPanel, payload: { selection: true } });
    root.focus({ preventScroll: true });
    return true;
  }

  const current = reactPanel.selection.get();
  const core = isStructuralSelection(current) ? current : undefined;
  const blockIds = hasCanvas
    ? canvas.items.flatMap((id) => {
        const element = elements.getElementNode(id);
        return element?.type === "block" ? blockIdsOf(element, blocks.getRootIds()) : [];
      })
    : (core?.blocks.map((block) => block.id) ?? []);
  const targets = topLevelSelection(blocks, blockIds);
  if (!targets.length || !targets.every((id) => blocks.canRemove(id))) {
    return false;
  }
  if (hasCanvas) {
    reactPanel.batchUpdates(() => {
      blocks.removeBlocks(targets);
      elements.removeElements(canvas.items);
    });
    selection.clear();
  } else {
    reactPanel.selection.delete();
  }
  root.focus({ preventScroll: true });
  requestAnimationFrame(() => root.focus({ preventScroll: true }));
  return true;
}
