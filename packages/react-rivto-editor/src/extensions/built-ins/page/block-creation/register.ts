import type { ReactEditorApi } from "../../../../editor/types";
/* <NO-COMMIT>
 * Enter приходит как из поля ввода, так и с корня поверхности. Во втором случае
 * у пустого контейнера может быть только структурное выделение без текстовой
 * каретки.
 * </NO-COMMIT> */
import { isStructuralSelection } from "@chulane/rivto";
import type { ReactPanelApi } from "../../../../panels/types";
/**
 * Enter dispatch for outline block splitting and creation.
 *
 * The declarative `block.create` binding decides which key invokes this action.
 * The resolved block view owns the semantic (split, insert-first-child, lift
 * an empty nested block). This module only reads the caret, deletes an
 * expanded selection, and claims the key.
 *
 * @module
 */
import { createBlockBehaviorContext } from "../../../../block-behaviors";
import {
  BUILTIN_KEYMAP,
  firstKeyboardTarget,
  isEditableKeyboardEvent,
  KEYBOARD_BINDING_IDS,
  /* <NO-COMMIT>
   * Команды клавиатуры читают актуальное выделение через панель, которой
   * принадлежит событие. Это важно, когда один документ открыт в нескольких
   * редакторах.
   * </NO-COMMIT> */
  readKeyboardSelection,
  shouldDeleteSelection,
} from "../../../../managers";

/**
 * Installs outline block splitting for Page and Edgeless surfaces.
 *
 * The first covered block supplies the only insertion target, so a multi-item
 * selection never creates several blocks. Expanded text is deleted first.
 * Shift+Enter remains native plaintext input.
 *
 * @param reactEditor - Runtime whose keyboard registry and views are used.
 * @returns Nothing; the binding is owned by the extension lifecycle.
 */
export function registerBlockCreation(reactEditor: ReactEditorApi): void {
  reactEditor.keyboard.register(
    {
      id: KEYBOARD_BINDING_IDS.blockCreate,
      keys: BUILTIN_KEYMAP[KEYBOARD_BINDING_IDS.blockCreate]!,
    },
    ({ reactPanel, raw: event, root }) => {
      if (!isEditableKeyboardEvent(event)) {
        /* <NO-COMMIT>
         * Когда фокус на самой поверхности, смысл Enter задаёт поведение
         * выбранного блока. Например, в пустом Bento так можно создать первую
         * плитку и на странице, и на холсте.
         * </NO-COMMIT> */
        return splitSelectedBlock(reactPanel, root);
      }
      // Read the key event's native caret synchronously. A newly focused editor
      // can receive Enter before the browser's deferred selectionchange event.
      /* <NO-COMMIT>
       * Сразу после перехода в другое поле браузер уже мог сдвинуть каретку,
       * пока selectionchange ещё не дошёл до панели. Берём диапазон из DOM
       * сейчас, а при его отсутствии используем сохранённое выделение панели.
       * </NO-COMMIT> */
      const selection = readKeyboardSelection(reactPanel.selection, reactPanel.blocks);
      const initialTarget = firstKeyboardTarget(selection);
      if (!initialTarget) {
        return false;
      }

      let claimed = false;
      // Selection deletion, text splitting, insertion, and nesting share one CRDT
      // transaction, so Enter is one collaborative update and one undo step.
      reactPanel.batchUpdates(() => {
        let target = initialTarget;
        if (shouldDeleteSelection(selection)) {
          reactPanel.selection.delete();
          const collapsed = firstKeyboardTarget(reactPanel.selection.get());
          if (!collapsed?.collapsed) {
            return;
          }
          target = collapsed;
        }
        const context = createBlockBehaviorContext(
          reactPanel,
          target.blockId,
          root,
          reactPanel.selection.get(),
        );
        if (!context) {
          return;
        }
        claimed = reactPanel.editor.blockBehaviors.dispatch("onSplit", context, target);
      });
      return claimed;
    },
  );
}

/* <NO-COMMIT>
 * Фокус должен стоять на самом корне. Enter на кнопке сохраняет её обычное
 * действие. Группу блоков и смешанное выделение с элементом холста тоже
 * пропускаем: у них нет единственного адресата для onSplit.
 * </NO-COMMIT> */
/**
 * Dispatches Enter to one structurally selected block when its surface owns focus.
 *
 * The selection remains intact until the registered block behavior chooses an
 * operation; selected blocks are not deleted before dispatch.
 *
 * @param reactPanel - Active panel providing selection and block behaviors.
 * @param root - Mounted surface receiving the keyboard event.
 * @returns Whether a registered behavior claimed the key.
 * @throws If a behavior or its delegated mutation fails.
 */
function splitSelectedBlock(reactPanel: ReactPanelApi, root: HTMLElement): boolean {
  const selection = reactPanel.selection.get();
  if (
    root.ownerDocument.activeElement !== root ||
    !selection ||
    !isStructuralSelection(selection) ||
    selection.blocks.length !== 1 ||
    selection.elements?.length
  ) {
    return false;
  }
  /* <NO-COMMIT>
   * Выбранный блок мог исчезнуть с момента выделения. Если у панели больше нет
   * цели или контекста для её поведения, оставляем клавишу другим обработчикам.
   * </NO-COMMIT> */
  const target = firstKeyboardTarget(selection);
  const context = target && createBlockBehaviorContext(reactPanel, target.blockId, root, selection);
  if (!target || !context) {
    return false;
  }
  return reactPanel.batchUpdates(() =>
    /* <NO-COMMIT>
     * Передаём onSplit исходное структурное выделение. Пустая доска сохраняется
     * как родитель, так что её обработчик может вставить ребёнка за один шаг
     * истории.
     * </NO-COMMIT> */
    reactPanel.editor.blockBehaviors.dispatch("onSplit", context, target),
  );
}
