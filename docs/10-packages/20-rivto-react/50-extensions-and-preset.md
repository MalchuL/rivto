# Extensions и `standardPreset`

## `ReactEditorExtension`

```ts
interface ReactEditorExtension {
  readonly id: string;
  setup(reactEditor: ReactEditorApi): void | (() => void);
}
```

- **`id`:** stable unique identity; duplicate installation throws.
- **`setup(reactEditor)`:** synchronously регистрирует behavior через capabilities.
- **Возвращает:** optional cleanup для ресурсов, которыми не владеет manager.
- **Исключения:** setup errors откатывают owned registrations и прерывают runtime creation.

Manager registrations автоматически принадлежат active extension lifecycle. Не нужно вручную сохранять disposer, если registration создана внутри `setup()`.

```ts
const analyticsExtension = (editor: DocumentEditorAPI): ReactEditorExtension => ({
  id: "app.analytics",
  setup(reactEditor) {
    return reactEditor.subscribe(() => report(editor.dump()));
  },
});
```

## `standardPreset(options?)`

- **Аргументы:** `StandardPresetOptions`.
- **Возвращает:** complete `ReactEditorExtension` с ID `rivto.standard`.
- **Исключения:** invalid trailing count и ошибки setup любой вложенной extension.

### `StandardPresetOptions`

- **`trailingBlockCount?: number`:** количество page-end add buttons; default `3`, positive integer.
- **`writing?: DefaultWritingBlockOptions`:** custom default writing type/renderer/factory/link handler.
  Preset устанавливает writing/error/separator blocks, page surface, history, text/block selection, slash/list/clipboard, navigation, indent/outdent, Enter/merge/delete, collapse и trailing controls.

Drag подключается через `pageDragExtension()`. Canvas surface и interactions подключаются через `...edgelessPreset({ surface })`.

### `pageDragExtension(options?)`

- **Аргументы:** `PageDragOptions`.
- **Возвращает:** extension `drag.page` для page и canvas cards.
- **Исключения:** `TypeError` при установке, если `documentIdentity` задан, но не является непустой строкой, или если `onExternalDrop` задан, но не является функцией.

Properties options:

- **`activationDistance?: number`:** CSS pixels движения указателя до начала drag; default `4`.
- **`documentIdentity?: string`:** стабильная identity логического документа, который показывает editor; default отсутствует.
  Host задаёт её, когда несколько views (split panes, синхронизированные реплики) имеют собственные editor и document model одного документа.
  Views с одинаковой identity считаются одним документом: drag между ними перемещает блоки на месте с сохранением ID,
  исключает перетаскиваемые блоки из соседей и запрещает drop в собственное выделение и его потомков.
  Изменение — один undo item в истории принимающего view; синхронизацию реплик по-прежнему выполняет host.
  Разные или отсутствующие identities сохраняют cross-document transfer, кроме views одного document model object.
- **`onExternalDrop?(drop)`:** host handler для pointer release вне editor occurrence.
  Rivto вызывает его только при реальном `pointerup` без принятого structural destination, когда hit лежит вне source root и вне любого registered drop surface (другой pane, canvas card).
  `drop.selectedIds` — блоки из structural selection на момент activation (включая selected descendants); `drop.rootIds` — selected IDs без selected ancestor; `drop.hit` — element under the pointer.
  Возврат `true` принимает release: hierarchy и selection не меняются, focus остаётся у host destination.
  Возврат `false` отклоняет только external claim: Rivto предлагает тот же release через `dropOutsideTargets` surfaces внутри occurrence (например canvas placement), которые всё ещё могут изменить документ, а затем возвращает focus в editor root.
  Escape, blur, pointercancel и detach handler не вызывают.

`edgelessPreset({ surface, visuals })` включает `edgelessVisualsExtension()` с регистрацией встроенных элементов и UI. Не добавляйте visuals повторно рядом с preset. Для ручной сборки остаются отдельные extension factories.

## `defaultWritingBlockExtension(options?)`

- **Аргументы:** `DefaultWritingBlockOptions`.
- **Возвращает:** extension `block.default-writing`.
- **Исключения:** block/renderer/slash registration и custom factory errors при использовании.

Properties options:

- `type` default `DEFAULT_WRITING_BLOCK_TYPE` (`"paragraph"`);
- `title` default `"Paragraph"`;
- `render` default `MarkdownContent`;
- `slashCommand` partial override;
- `factory: BlockFactory` объединяет создание и распознавание writing blocks;
- `factory.createEmptyBlock()` используется для Enter/trailing/separator, а clipboard сохраняет прежнее использование только типа;
- `factory.isEmptyBlock()` используется для reset/outdent behavior;
- `factory.isBlock()` распознаёт native type независимо от пустоты;
- `onMarkdownLinkClick({ blockId, href, event })` для host routing.

## Individual built-ins

Индивидуальные factories импортируются из subpath:

```ts
import {
  pageSurfaceExtension,
  historyExtension,
  indentExtension,
} from "@chulane/rivto-react/extensions";
```

| Группа            | Extensions                                                                                                              |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Surfaces          | `pageSurfaceExtension`, `edgelessSurfaceExtension`                                                                      |
| History/clipboard | `historyExtension`, `clipboardExtension`                                                                                |
| Selection         | `textSelectionExtension`, `blockSelectionExtension`, `selectionDeletionExtension`                                       |
| Navigation        | `caretNavigationExtension`, `blockSelectionNavigationExtension`, `keyboardBlockMoveExtension`                           |
| Writing           | `blockCreationExtension`, `blockMergeExtension`, `blockOutdentExtension`, `emptyBlockResetExtension`, `indentExtension` |
| Page UI           | `trailingBlockExtension`, `collapseExtension`, `listShortcutsExtension`, `slashCommandExtension`                        |
| Optional drag     | `pageDragExtension`                                                                                                     |
| Edgeless          | `edgelessSelectionExtension`, `edgelessTransformExtension`, `edgelessDeletionExtension`, `edgelessMovementExtension`    |

## Extension ordering

Setup идёт слева направо, cleanup — справа налево. Dependencies ставьте раньше consumers. Например, custom behavior, использующий `defaultWritingBlockFactory.createEmptyBlock()`, должен идти после `defaultWritingBlockExtension`; в preset этот порядок уже соблюдён.

## Mounted UI и wrappers

- `reactEditor.extensions.mount(Component)` добавляет headless/visual component рядом с surface.
- `surfaces.registerEditorWrapper(Wrapper, mode?)` оборачивает всё содержимое `EditorPanel`.
- `surfaces.registerBlockWrapper(mode, Wrapper)` оборачивает каждый recursive block.

Mounted component присутствует во всех modes. Mode-specific behavior ограничивайте через event definition или `useContext(SurfaceContext)`.
