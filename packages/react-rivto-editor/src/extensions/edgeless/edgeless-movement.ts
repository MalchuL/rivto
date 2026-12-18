import { EDITOR_CONTROL_SELECTOR } from "../../constants";
import type { ReactPanelApi } from "../../panels/types";
import type { ReactEditorApi } from "../../editor/types";
import { BUILTIN_KEYMAP, KEYBOARD_BINDING_IDS } from "../../managers";
import { getEdgelessRuntime } from "../built-ins/selection/edgeless-runtime";

/**
 * Registers eight exact arrow-key bindings for moving selected canvas roots.
 *
 * @param host - Supplies only shared keyboard registration; each dispatch supplies its receiving panel.
 * @returns The extension owns the bindings for its current activation.
 * @throws If a binding cannot be registered.
 */
export function registerEdgelessMovement(host: {
  readonly keyboard: Pick<ReactEditorApi["keyboard"], "register">;
}): void {
  const bind = (id: string, dx: number, dy: number) =>
    host.keyboard.register(
      {
        id,
        keys: BUILTIN_KEYMAP[id],
        mode: "edgeless",
        when: ({ reactPanel, raw: event }) => {
          const selection = getEdgelessRuntime(reactPanel).snapshot();
          const target = event.target;
          return (
            selection.active &&
            selection.items.length > 0 &&
            target instanceof HTMLElement &&
            !target.isContentEditable &&
            !target.closest(EDITOR_CONTROL_SELECTOR) &&
            !/^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(target.tagName)
          );
        },
      },
      ({ reactPanel }) => moveSelectedElements(reactPanel, dx, dy),
    );

  bind(KEYBOARD_BINDING_IDS.edgelessMoveLeft, -1, 0);
  bind(KEYBOARD_BINDING_IDS.edgelessMoveRight, 1, 0);
  bind(KEYBOARD_BINDING_IDS.edgelessMoveUp, 0, -1);
  bind(KEYBOARD_BINDING_IDS.edgelessMoveDown, 0, 1);
  bind(KEYBOARD_BINDING_IDS.edgelessMoveFastLeft, -10, 0);
  bind(KEYBOARD_BINDING_IDS.edgelessMoveFastRight, 10, 0);
  bind(KEYBOARD_BINDING_IDS.edgelessMoveFastUp, 0, -10);
  bind(KEYBOARD_BINDING_IDS.edgelessMoveFastDown, 0, 10);
}

/**
 * Moves the receiving panel's selected canvas elements by one keyboard step.
 *
 * Uses the registered visual movement command when supplied. The fallback moves
 * the selected elements' frames directly through the panel's bounded operations.
 *
 * @param reactPanel - Occurrence owning the current selection and movement boundaries.
 * @param dx - Horizontal step in canvas pixels.
 * @param dy - Vertical step in canvas pixels.
 * @returns Whether there was a selection to move.
 * @throws If the movement command or element update fails.
 */
function moveSelectedElements(reactPanel: ReactPanelApi, dx: number, dy: number): boolean {
  const items = getEdgelessRuntime(reactPanel).snapshot().items;
  if (!items.length) {
    return false;
  }
  const { commands } = reactPanel.document;
  if (commands.has("edgeless.selection.move")) {
    commands.execute("edgeless.selection.move", { reactPanel, payload: { dx, dy } });
  } else {
    const updates = items.flatMap((id) => {
      const element = reactPanel.elements.getElementNode(id);
      return element
        ? [{ id, patch: { frame: { x: element.frame.x + dx, y: element.frame.y + dy } } }]
        : [];
    });
    if (updates.length) {
      reactPanel.elements.updateElements(updates);
    }
  }
  return true;
}
