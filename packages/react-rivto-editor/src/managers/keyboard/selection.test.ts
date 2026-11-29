import { KEYBOARD_BINDING_IDS } from "./keymap";
import type { KeyboardApi } from "./keyboard-api";
import { isSelectionTogglePress } from "./selection";

const keyboard: Pick<KeyboardApi, "list"> = {
  list: () => [
    {
      id: KEYBOARD_BINDING_IDS.blockSelectionModifierDown,
      defaultKeys: ["Control", "Meta"],
      keys: ["Shift+Alt"],
      overridden: true,
      disabled: false,
      installed: true,
      phase: "keydown",
      target: "window",
      priority: 0,
      conflicts: [],
    },
  ],
};

test("matches pointer modifiers against the live selection binding", () => {
  expect(
    isSelectionTogglePress(keyboard, {
      ctrlKey: false,
      metaKey: false,
      shiftKey: true,
      altKey: true,
    }),
  ).toBe(true);
  expect(
    isSelectionTogglePress(keyboard, {
      ctrlKey: true,
      metaKey: false,
      shiftKey: false,
      altKey: false,
    }),
  ).toBe(false);
  expect(
    isSelectionTogglePress(keyboard, {
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      altKey: false,
    }),
  ).toBe(false);
});
