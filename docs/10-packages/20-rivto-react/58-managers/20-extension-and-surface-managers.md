# `ExtensionManager` и `SurfaceManager`

## `ExtensionManager`

`reactEditor.extensions` управляет регистрацией, активацией по зависимостям, rollback, очисткой ресурсов и компонентами рядом с активной поверхностью.

### Properties

- readonly `revision: number`: меняется при mounted component registration.
- readonly `shared`: вклады и подписки, общие для панелей одного React-редактора.
- Extension IDs, disposers и destroyed state приватны.

### Public methods

- `mount(Component)` принимает headless/visual React component, возвращает disposer, throws после destroy. Один Component можно mount несколько раз как разные registrations.
- `getComponents()` возвращает defensive readonly list в declaration order.
- `subscribe(listener)` возвращает unsubscribe.
- `install(extension)` резервирует ID и возвращает идемпотентный disposer. `setup` выполняется синхронно, когда активны все `requires`. При удалении зависимости активные потребители освобождают ресурсы и ждут её повторной установки. Disposer прекращает ожидание и освобождает ID.
- `getExtension(id)` возвращает исходный объект активного расширения с типизированным `fields` для ID из `InstalledExtensions`.
- `getMissingRequirements(id)` возвращает список неактивных зависимостей зарегистрированного расширения или `undefined` для незарегистрированного ID.
- `withExtension(id, connect)` подключает необязательную интеграцию к активному расширению. При исчезновении любого участника освобождаются ресурсы подключения. Пока подписка жива, повторная активация зависимости снова вызывает `connect`.

`subscribe()` слушает один revision stream mounted components. Можно зарегистрировать несколько distinct listeners: `RevisionStore` добавляет их в `Set` и ничего не заменяет. Та же function reference имеет одну effective registration. Returned unsubscribe idempotent; initial callback отсутствует, поэтому current value читается через `revision`/`getComponents()`. `destroy()` очищает все оставшиеся listeners.

### Runtime methods класса

`ReactEditor` передаёт исходный список расширений в `initialize(extensions)`. Установка проверяет пустые и занятые ID и циклы зависимостей. `registerCleanup(release)` возвращает идемпотентный disposer. Синхронные регистрации внутри `setup`, включая вложенные `install`, принадлежат текущей активации и откатываются при сбое. После `setup` disposer хранит и вызывает его получатель. `assertActive()` после начала teardown выбрасывает `React editor is destroyed`. Повторный `destroy()` безопасен. При очистке сначала освобождаются зависимые подключения, затем вызывается custom cleanup, после него регистрации освобождаются в обратном порядке.

### Modes

Mounted components mode-independent и остаются в tree при surface switch. Component сам использует `useContext(SurfaceContext)` либо mode-filtered events. Это сохраняет его React state между page и edgeless, если он не возвращает `null`/не remounts собственные children.

## `SurfaceManager`

`reactEditor.surfaces` владеет root component на каждый `EditorMode`, block wrappers и editor wrappers.

### Properties

- readonly `revision: number`.
- Surface map и wrapper lists private; getters возвращают components/defensive arrays.

### Surface methods

- `register(mode, Surface)` → disposer; throws для duplicate mode/destroyed runtime.
- `delete(mode)` → `boolean`.
- `get(mode)` → component или `undefined`.

`EditorPanel` вызывает `get(activeMode)` и throws, если surface отсутствует.

### Wrapper methods

- `registerBlockWrapper(mode, Wrapper)` → exact disposer.
- `getBlockWrappers(mode)` → readonly ordered list.
- `registerEditorWrapper(Wrapper, mode?)` → disposer; mode может быть one/many/omitted.
- `getEditorWrappers(mode)` → filtered ordered list.
- `subscribe(listener)` → unsubscribe.

Surface `subscribe()` имеет ту же семантику `RevisionStore`: один stream registry revision, несколько distinct callbacks без override, deduplication одинаковой function reference, idempotent unsubscribe и отсутствие immediate notification. Изменения surface, block wrappers и editor wrappers вызывают общий stream; subscriber перечитывает `revision` и нужный getter. Destroy очищает subscriptions.

Первый registered wrapper — outermost. Block wrappers применяются только к указанной surface и получают один и тот же persisted block snapshot. Editor wrapper оборачивает children, extension components и active surface целиком.

### Block slots

`registerBlockSlot({ position, component, priority?, mode?, when? })` добавляет component с контекстом `{ block, mode, selected }` и возвращает disposer. `getBlockSlots(position, props)` возвращает отфильтрованные components в порядке priority. Slots используют общий registry revision и cleanup extensions.

Позиции по краям и `start`/`end` принадлежат строке блока. Позиция `body` находится под строкой, перед обычными children; embedding размещает там свой source view, чтобы controls строки не охватывали вложенный редактор. Block wrappers продолжают декорировать единый каркас, а renderer отвечает за содержимое строки.

### Mode switch

Switch не переносит DOM root вручную: old surface ref передаёт `null`, new surface вызывает `useEditorRoot().ref`; `EditorPanel` обновляет EventManager. Core document и portable selection остаются теми же.
