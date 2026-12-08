<!-- <NO-COMMIT>
  Привязка живёт в документе и переживает закрытие редактора. Решение, где её
  показать, принимает представление: исходная Page рисует карточку у блока,
  встроенное повторение того же блока её не дублирует.
  </NO-COMMIT> -->
# Side blocks and side layout

Side blocks are React components associated with document blocks or canvas
elements. Their association records live in document plugin data and are not
included in block clipboard payloads. A renderer may keep lightweight data in
the record, or point at an ordinary document-owned block subtree for editable
content.
Side layout places registered cards beside their anchors in the page editor.
The comments extension also displays canvas discussions in a separate sidebar.
Embedded views do not render the side-block plugin data.

## Page setup

<!-- <NO-COMMIT>
  У документа два служебных корня. Поэтому первый авторский абзац ищут среди
  детей pageRootId или через основную панель. getRootIds() полного редактора
  вернёт и страницу, и хранилище заметок.
  </NO-COMMIT> -->
Editable side content uses one scoped page inside the same document. The
document has two reserved document roots: `pageRootId` owns the authored page
blocks, while `storageRootId` owns the roots referenced by editable side-block
records. A full-document root read therefore sees both reserved roots. The
normal Page panel is scoped to `pageRootId`, so its root IDs are only the page's
visible blocks; side roots remain outside that panel boundary.

<!-- <NO-COMMIT>
  Расширение сначала регистрирует типы служебных блоков. Только после этого
  владелец создаёт корни и публикует снимок, чтобы реплика получила и сами
  блоки, и их адреса.
  </NO-COMMIT> -->
The host that creates a new document must first register
`sideLayoutExtension`, then prepare this structure before it starts replication
or publishes the initial snapshot:

```ts
import { prepareSideBlockPage } from "@chulane/rivto-react";

// `editor` is a React editor whose extension setup has already completed.
const { pageRootId, storageRootId } = prepareSideBlockPage(editor);
// Persist the document or connect its provider only after preparation.
```

<!-- <NO-COMMIT>
  Вторая вкладка ждёт опубликованную пару ID, даже если исходный текст уже
  виден. Подготовка владельцем исключена из Undo: первое нажатие после открытия
  сохраняет оба корня.
  </NO-COMMIT> -->
Preparation is host initialization, not a peer startup step. Replicas discover
the persisted IDs instead of creating competing roots. The preparation
transaction is excluded from user undo history:

```ts
import { getSideBlockPage } from "@chulane/rivto-react";

const page = getSideBlockPage(editor.getDocument());
if (!page) {
  throw new Error("Document has not been prepared for editable side blocks");
}

const { pageRootId, storageRootId } = page;
```

<!-- <NO-COMMIT>
  undefined означает, что пару сейчас нельзя использовать. Возможны ещё не
  пришедшие данные, другой тип или вложенный корень. По одному этому результату
  реплика не должна начинать подготовку.
  </NO-COMMIT> -->
Use `pageRootId` as the normal `EditorPanel` root. `storageRootId` is a storage
boundary for setup and side-root placement, not a Page panel ID. Block IDs stay
unique across the complete document, not merely within either panel.
`getSideBlockPage` returns `undefined` if the descriptor is missing or malformed,
if either reserved root is missing or nested, or if its type has changed.

## Registration and creation

<!-- <NO-COMMIT>
  По полю type страница выбирает способ чтения data. У этих двух примеров
  несовместимые форматы: строка для textarea и ссылка на дерево блоков для
  редактора.
  </NO-COMMIT> -->
Given the host's existing `coreEditor`, use separate persisted types for
lightweight data and editable block content.
The editable renderer validates its unknown plugin data and storage ownership
before it opens a scoped editor:

<!-- <NO-COMMIT>
  У лёгкой заметки текст — всё содержимое записи. Ввод заменяет строку целиком.
  При неожиданном формате вместо поля ввода появится сообщение об ошибке.
  </NO-COMMIT> -->
<!-- <NO-COMMIT>
  В примере разрешён только пишущий блок непосредственно под storageRootId.
  Просто существующий блок с таким же ID в авторской ветке нельзя превращать в
  корень редактируемой заметки.
  </NO-COMMIT> -->
<!-- <NO-COMMIT>
  EditableNote проверяет ссылку в документе вызывающей панели. Вложенная Page
  показывает детей найденного контейнера, а сам контейнер остаётся за границей
  редактируемых строк.
  </NO-COMMIT> -->
<!-- <NO-COMMIT>
  Пример задаёт слева зазор 24 пикселя и центрирование, справа — заход на 8
  пикселей внутрь и выравнивание по верху. Эти различия не требуют второго
  экземпляра раскладки.
  </NO-COMMIT> -->
<!-- <NO-COMMIT>
  Обе регистрации сделаны в реестре, который уже передан Page. Когда расширение
  снимет рендереры, карточки исчезнут с открытой страницы, а их записи останутся
  доступны после подключения типов.
  </NO-COMMIT> -->
<!-- <NO-COMMIT>
  У двух записей общий якорь, но разное влияние на текст: строковая заметка с
  flow может заходить ниже якоря, а reserve у дерева блоков оставляет место для
  его детей.
  </NO-COMMIT> -->
```tsx
import type { DocumentModel } from "@chulane/document-model";
import {
  createEditableSideBlock,
  createReactEditor,
  createSideBlock,
  DEFAULT_WRITING_BLOCK_TYPE,
  getSideBlock,
  getSideBlockPage,
  getSideBlocks,
  prepareSideBlockPage,
  SideLayoutRegistry,
  sideLayoutExtension,
  SideBlockContent,
  SideBlockEditor,
  standardPreset,
  useReactPanel,
  type SideBlockRendererProps,
} from "@chulane/rivto-react";

const LIGHTWEIGHT_NOTE_TYPE = "app.lightweight-note";
const EDITABLE_NOTE_TYPE = "app.editable-note";

function LightweightNote({ block, update, remove }: SideBlockRendererProps) {
  if (typeof block.data !== "string") {
    return <div role="alert">Invalid lightweight note data</div>;
  }
  return (
    <div>
      <textarea
        aria-label="Note"
        value={block.data}
        onChange={(event) => update(event.currentTarget.value)}
      />
      <button type="button" onClick={remove}>Delete</button>
    </div>
  );
}

function readEditableRootId(
  document: Pick<DocumentModel, "blocks" | "pluginData">,
  data: unknown,
): string | undefined {
  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    !("rootBlockId" in data)
  ) {
    return undefined;
  }
  const rootBlockId = data.rootBlockId;
  const page = getSideBlockPage(document);
  if (
    typeof rootBlockId !== "string" ||
    !rootBlockId ||
    !page ||
    document.blocks.getParentId(rootBlockId) !== page.storageRootId ||
    document.blocks.getBlockNode(rootBlockId)?.type !== DEFAULT_WRITING_BLOCK_TYPE
  ) {
    return undefined;
  }
  return rootBlockId;
}

function EditableNote({ block }: SideBlockRendererProps) {
  const panel = useReactPanel();
  const rootBlockId = readEditableRootId(panel.editor.getDocument(), block.data);
  if (!rootBlockId) {
    return <div role="alert">Invalid editable note data</div>;
  }
  return (
    <SideBlockEditor rootBlockId={rootBlockId}>
      <SideBlockContent />
    </SideBlockEditor>
  );
}

// createReactEditor runs extension setup before it returns. Preparation must
// happen afterward because it creates the extension's reserved block types.
const registry = new SideLayoutRegistry();
const reactEditor = createReactEditor({
  editor: coreEditor,
  extensions: [
    standardPreset(),
    sideLayoutExtension({
      registry,
      defaultWidth: 240,
      layout: {
        left: { alignment: "center", overlap: "down", offset: 24 },
        right: { alignment: "top", overlap: "uniform", offset: -8 },
      },
    }),
    {
      id: "example.notes",
      setup(editor) {
        editor.extensions.registerCleanup(
          registry.register({ type: LIGHTWEIGHT_NOTE_TYPE, render: LightweightNote }),
        );
        editor.extensions.registerCleanup(
          registry.register({ type: EDITABLE_NOTE_TYPE, render: EditableNote }),
        );
      },
    },
  ],
});

const { pageRootId } = prepareSideBlockPage(reactEditor);
const anchor = reactEditor.blocks.insertBlock(
  { type: DEFAULT_WRITING_BLOCK_TYPE, content: "Page paragraph" },
  { parentId: pageRootId },
);

createSideBlock(reactEditor.getDocument(), {
  anchorId: anchor.id,
  type: LIGHTWEIGHT_NOTE_TYPE,
  data: "A lightweight note",
  spacing: "flow",
});

const note = createEditableSideBlock(reactEditor, {
  anchorId: anchor.id,
  type: EDITABLE_NOTE_TYPE,
  placement: "right",
  spacing: "reserve",
  container: {
    // Registered by standardPreset before prepareSideBlockPage runs.
    type: DEFAULT_WRITING_BLOCK_TYPE,
    children: [
      { type: DEFAULT_WRITING_BLOCK_TYPE, content: "An editable note" },
    ],
  },
});

const rootBlockId = note.data.rootBlockId;
```

<!-- <NO-COMMIT>
  Сначала нужно зарегистрировать тип контейнера, как и для вставки на Page.
  Результат даёт фактический ID созданного блока: его нужно использовать для
  следующих правок, даже если входные данные были без ID.
  </NO-COMMIT> -->
`createEditableSideBlock` accepts an ordinary `BlockInput`; registered block
processors and validation apply exactly as they do to Page creation. The
returned side-block record always stores the created container ID in
`data.rootBlockId`. The example uses the built-in writing block as its container;
a custom container type must likewise be registered before creation. There are
no separate AI or side-editor mutation methods.

<!-- <NO-COMMIT>
  Между перечислением и чтением запись могли удалить, а её контейнер —
  перенести. Пример заново сверяет тип и родителя перед тем, как вернуть адрес
  для редактирования.
  </NO-COMMIT> -->
An editing agent can rediscover records after a reload without retaining local
objects. List the current records, re-read each selected ID, and reject unknown
or stale data before editing its subtree:

```ts
const document = reactEditor.getDocument();
const editableNotes = getSideBlocks(document).flatMap((listed) => {
  const current = getSideBlock(document, listed.id);
  if (!current || current.type !== EDITABLE_NOTE_TYPE) {
    return [];
  }
  const rootBlockId = readEditableRootId(document, current.data);
  return rootBlockId ? [{ record: current, rootBlockId }] : [];
});
```

<!-- <NO-COMMIT>
  У высокой заметки reserve сдвигает соседние строки лишь на выступающую часть.
  Flow оставляет строки на месте. Для обеих политик внешний край виден, только
  если оболочка страницы допускает переполнение.
  </NO-COMMIT> -->
`spacing: "reserve"` is the default and reserves vertical room above and below
the anchor row where the component extends past it. With `"flow"`, the
component can extend beside neighboring document rows.
`placement: "right"` is the default; `"left"` places a component on the other
side. Left and right components sit outside the page column and do not narrow it;
flowing components also do not add vertical space. The host must allow overflow
where those components should be visible.

<!-- <NO-COMMIT>
  Реестр принадлежит хосту и может обслуживать уже смонтированную Page. Поздняя
  регистрация сразу показывает записи этого типа. Повторная регистрация того же
  типа вызывает ошибку.
  </NO-COMMIT> -->
The host creates a `SideLayoutRegistry` and passes it to the page layout and the
extensions that contribute cards. Each extension registers its renderer and
layout together in `setup`. Return the registration disposer for a single
registration or attach it to the extension with `editor.extensions.registerCleanup`
when setup owns multiple resources. The registry rejects duplicate types and
refreshes mounted pages when registrations change. Records of unregistered
types remain in the document.

<!-- <NO-COMMIT>
  Карточка review должна уступать место и комментариям, и заметкам. Её
  собственные 40 пикселей отступа и привязка верха к строке действуют независимо
  от имён этих слоёв.
  </NO-COMMIT> -->
```ts
editor.extensions.registerCleanup(
  registry.register({
    type: "review",
    render: ReviewCard,
    layout: { alignment: "top", offset: 40, layers: ["comments", "notes"] },
  }),
);
```

<!-- <NO-COMMIT>
  Если выровненные у якорей карточки пересеклись, down двигает следующую вниз.
  Uniform может сдвинуть и предыдущие, чтобы распределить отклонение от желаемых
  позиций.
  </NO-COMMIT> -->
The optional per-type `layout` takes precedence over the shared alignment and
horizontal offset in `sideLayoutExtension`. Both sides default to centered
alignment and downward overlap. Top alignment starts a card at the top of its
anchor row. Downward overlap moves a colliding card below the preceding card.
Uniform overlap redistributes a colliding run around its preferred positions.

<!-- <NO-COMMIT>
  Карточка в двух слоях получает одну позицию по большему из требуемых сдвигов.
  Её высота не складывается дважды при резервировании. Карточки без общего слоя
  вправе перекрываться.
  </NO-COMMIT> -->
Different layers can overlap in the same physical area. A card participates in
every listed layer at a single position determined by the largest required
shift. Types without an assignment share an implicit layer. When the page
displays any explicit layers, it uses downward collision handling. The page
reserves space from the largest overflow at each edge of an anchor row.

<!-- <NO-COMMIT>
  Без настроек типа и стороны зазор следует за CSS хоста даже после
  монтирования. Если слева он вырос с 16 до 40 пикселей, собственные 24 пикселя
  правого типа остаются прежними.
  </NO-COMMIT> -->
The signed offset is in CSS pixels. Zero meets the editor edge and negative
values overlap it. A card without a type offset uses its side's shared offset,
then `--rivto-side-block-gap`, which defaults to 16px. Full-width cards start
at the editor edge.

<!-- <NO-COMMIT>
  Полноширинная карточка проходит под строкой якоря через обе боковые области. С
  flow следующий абзац остаётся на месте и может быть закрыт карточкой. reserve
  освобождает под неё высоту.
  </NO-COMMIT> -->
`placement: "full"` spans the editor width below the anchor row rather than
using either side's alignment setting. It participates in collision avoidance
across both side columns in its layers. Full-width content with `"flow"` can cover subsequent
document content; use `"reserve"` when it must push content down.

<!-- <NO-COMMIT>
  First выбирает первую смонтированную карточку внутри компонента. После её
  удаления линия переходит к следующей. Если рендерер вообще не создаёт
  карточек, линию ведут к его оболочке.
  </NO-COMMIT> -->
Left and right components show a curved connector to the center of the nearest
side of their anchor row. `layout.connectors` selects `"first"` (the default),
`"all"`, `"center"`, or `"none"`. First connects the first mounted
`SideBlockCard`; all connects every mounted card; center connects once at the
page-facing edge and vertical center of all card bounds. A non-disabled mode
falls back to the component bounds when a lightweight renderer has no cards.
Full-width components never show a connector.

<!-- <NO-COMMIT>
  Выбор линий применяется к уже открытым панелям. Текст, выделенная область
  документа и шаги Undo не требуют пересоздания редактора. После перезагрузки
  выбор снова берётся из настроек расширения.
  </NO-COMMIT> -->
Wrap mounted panels in `SideLayoutConnectorModeContext.Provider` to apply a live,
presentation-only override. An undefined context value keeps the extension's
configured `layout.connectors` value. Changing the context value updates the
existing layout without replacing the editor, panel, document, or side content.
The demo exposes this override as the `Side block wires` select. Its choice is
session-only host state and returns to the configured default after a reload.

<!-- <NO-COMMIT>
  У размонтированного виртуализацией якоря нет строки для измерения. Карточка
  скрывается, а при возврате к этой строке снова появляется с теми же данными
  документа.
  </NO-COMMIT> -->
Components are ordered by anchor position and creation time. The layout only
measures mounted anchors and the cards needed by the selected connector mode.
Side components are hidden while their anchor is collapsed, outside the panel,
or unmounted by virtualization, and return when it mounts again.

<!-- <NO-COMMIT>
  До отпускания указателя меняется только видимая ширина. Escape или
  pointercancel возвращают исходный размер. После подтверждения одно Undo
  восстанавливает даже отсутствие собственного width.
  </NO-COMMIT> -->
`defaultWidth` sets the extension's preferred left and right column width in CSS
pixels. It accepts 120 through 960; each note can persist an independent `width`
override in the same range after its outer-edge separator is dragged or adjusted
with the horizontal arrow keys. The page-facing edge remains fixed. Pointer
cancellation and Escape discard the live preview, while pointer release and each
arrow key create one undoable history item. Full-width notes ignore `width`.

<!-- <NO-COMMIT>
  Ширину ограничивает реальное место с конкретной стороны окна. У сдвинутой
  страницы левая заметка может ужаться до края окна, пока справа ещё помещаются
  все 220 пикселей демо.
  </NO-COMMIT> -->
When `defaultWidth` is omitted, the extension leaves width ownership with the
host's `--rivto-side-block-width` CSS custom property and its existing
`min(280px, 35vw)` fallback. The preferred default or stored override is still
bounded by the available viewport gutter, so it can shrink without changing the
persisted preference and expand again when room returns. Host responsive rules
can continue to place notes in the document flow at `width: 100%`; the demo hides
the outer-edge controls in that layout. `--rivto-side-block-gap` defaults to 16px.

<!-- <NO-COMMIT>
  Ширина и data записываются отдельно. Поэтому после восстановления снимка один
  участник может править текст, а второй — тянуть ручку той же заметки, не теряя
  ни одной из этих правок.
  </NO-COMMIT> -->
<!-- <NO-COMMIT>
  Якорь адресуется по ID. При перемещении строка уносит за собой привязку. При
  копировании новый блок получает новый ID, а независимая запись в буфер блоков
  не попадает.
  </NO-COMMIT> -->
Use `createSideBlock`, `updateSideBlockData`, `updateSideBlockWidth`, and
`deleteSideBlock` for lightweight record mutations.
They use the document's history and enforce portable plugin data. Each side block
has an independent namespace so different records created concurrently merge.
Width overrides use a separate namespace and merge with concurrent content
edits, including after a portable snapshot restore. Concurrent edits to the
same content or width use the CRDT's conflict resolution.
Keep data small and use independent records when independent concurrent edits must
merge. Snapshots include plugin data. Moving an anchor retains the association;
copying a document block does not copy its side blocks. Deleting an anchor retains
its side blocks as hidden orphan records so undo can restore them without data
loss. Applications can explicitly delete unwanted records.

<!-- <NO-COMMIT>
  Редактируемые дети доступны через обычные операции blocks с явным родителем.
  Для обхода после вставки берём актуальные childIds: список из старого снимка
  не увидит свежих правок.
  </NO-COMMIT> -->
Editable content uses ordinary `reactEditor.blocks` methods. Each mutation below is
an undoable editor operation; wrap related operations in
`reactEditor.history.batchUpdates` when they must undo together:

<!-- <NO-COMMIT>
  Удалить одну запись недостаточно для удаления принадлежащих ей детей. В
  примере владелец явно удаляет обе части в группе, так что Undo возвращает
  привязку и исходные ID блоков вместе.
  </NO-COMMIT> -->
```ts
import { deleteSideBlock } from "@chulane/rivto-react";

const rootBlockId = note.data.rootBlockId;

// Append a block to this side item.
const child = reactEditor.blocks.insertBlock(
  { type: DEFAULT_WRITING_BLOCK_TYPE, content: "Second paragraph" },
  { parentId: rootBlockId },
);

// Update it, list the container's current children, then remove it.
reactEditor.blocks.updateBlock(child.id, { content: "Updated paragraph" });
const children = reactEditor.blocks
  .getChildIds(rootBlockId)
  .map((id) => reactEditor.blocks.getBlockNode(id));
reactEditor.blocks.removeBlock(child.id);

// Removing a complete side item deletes its association and owned subtree as
// one undo item.
reactEditor.history.batchUpdates(() => {
  deleteSideBlock(reactEditor.getDocument(), note.id);
  reactEditor.blocks.removeBlock(rootBlockId);
});
```

<!-- <NO-COMMIT>
  При переносе полного снимка нужны и blocks, и pluginData: первая часть
  содержит оба дерева, вторая указывает, какой корень показывать как страницу и
  как найти содержимое каждой заметки.
  </NO-COMMIT> -->
The persisted association fields are `id`, `anchorId`, `anchorType`, `type`,
`spacing`, `placement`, optional `width`, `createdAt`, and portable `data`. For
editable records, `data` contains `rootBlockId`. The page descriptor persists `pageRootId` and
`storageRootId`; the reserved document roots use the
`rivto.side-block-page` and `rivto.side-block-storage` block types. The page,
side containers, and their descendants otherwise use ordinary persisted block
fields. A schema-v9 snapshot therefore contains both complete root trees in
`blocks` and the descriptor and associations in `pluginData`.

<!-- <NO-COMMIT>
  Один компонент ветки можно передать в оба представления. Разные сообщения
  хранятся отдельными полями. Одновременные правки одного сообщения разрешаются
  на уровне его поля.
  </NO-COMMIT> -->
<!-- <NO-COMMIT>
  Корни заметки показаны отдельными карточками, но Bento, Kanban и Table
  сохраняют детей и открываются развёрнутыми с теми же блоками. Рендереры и
  действия, зарегистрированные позже, доступны уже открытой панели.
  </NO-COMMIT> -->
<!-- <NO-COMMIT>
  Для жестов переноса нужен pageDragExtension. У внешней кромки зазора блок
  становится соседом, в теле обычной строки — ребёнком. У явной зоны колонки
  действует её собственное место приёма.
  </NO-COMMIT> -->
<!-- <NO-COMMIT>
  Shift+F10 адресует блок с фокусом. Если меню открыто у родителя, правка
  ребёнка в документе может сразу изменить список действий. Событие во вложенном
  редакторе остаётся у этого редактора.
  </NO-COMMIT> -->
The comments example registers `createCommentSideBlockRenderer` under
`COMMENT_SIDE_BLOCK_TYPE` and installs `commentsExtension`. Pass the same
`{ component: MyComment }` option to both to replace the default thread in page
and canvas views. The component receives `SideBlockRendererProps`; it owns its
own presentation and message behavior. Messages in the default component are stored
as separate collaborative fields per thread; editing the same message
concurrently uses conflict resolution for that field. The default demo shows a
flow note on each side. Each demo note is created with
`createEditableSideBlock`; the root's children are ordinary collaborative
document blocks. The demo registers a contentless
`demo.side-note-container` block as that root and uses the shared container
behavior. Its children retain their own
IDs, type, content, properties, list properties, plugin data and
children use the document manager. The demo displays each child in a
separate card using its registered Page layout and block renderer. The demo creates an
independent panel for each note; it reads and writes the document subtree while
the side root remains outside the page panel. Its
slash and block context menus use the shared runtime registrations, including
block types registered after the side panel mounts. Side panels support block
deletion, duplication, and merging with Backspace. List and background menu actions use the shared Page
presentation. The panel can read, edit, insert, move, indent, outdent, and import nested blocks.
Side-block property updates, type changes, creation, and import run the editor's
registered block processors. Ordered property batches use the same intermediate
processor state as document updates and publish only after all changes succeed.
Keyboard indent and outdent resolve move policies against the invoking panel's
collection, including nested blocks; Backspace at the start of a nested block
can also outdent it within the side panel.
Columns stack their lanes when their available width cannot accommodate them
side by side; their drop axis follows the displayed layout.
The shared expanded-container dialog opens the document-owned subtree, so Bento,
Kanban, and Table blocks in a side note retain their editable children.
When the host installs `pageDragExtension`, side panels use the same drag handles,
drop feedback, and block movement policies as other Page occurrences. Ordinary
outlines retain Page's depth bands: drop on block content for a child outline, at
the outer edge of a gap for a sibling line, or farther inward along a lower boundary
for an indented child line. Explicit container lanes and backgrounds retain their
registered placement. Blocks can be reordered or nested within a note and moved
between eligible panels, and keyboard indent/outdent remains available. These moves
use document history and can be undone. Without that extension, the side editor
retains its non-drag interactions.
The block context menu can also be opened from a focused side block with
Shift+F10 or the Context Menu key; dismissing it restores keyboard focus.
While the menu remains open, document updates refresh registered actions and
their checked states, including actions that inspect nested blocks. Application
state outside the document does not independently trigger a menu refresh.
An editor embedded inside a side block retains its own context-menu input and
does not open the enclosing side card's menu.

<!-- <NO-COMMIT>
  Пустая строка rootElementId даёт панели заметки пустой набор элементов: при
  монтировании у неё нет основания создавать или обновлять карточки холста. У
  обычных панелей null означает доступ ко всему дереву элементов.
  </NO-COMMIT> -->
<!-- <NO-COMMIT>
  Поля заметки входят в принимающую поверхность. В пустую область можно бросить
  PNG. После Undo снова появится кнопка, а Enter создаст пишущий блок с кареткой
  уже внутри него.
  </NO-COMMIT> -->
<!-- <NO-COMMIT>
  У каждой заметки своё выделение. Команды вложения, удаления и вставки работают
  в границах её контейнера. Undo общее для документа, поэтому оно возвращает и
  перенос между допустимыми панелями.
  </NO-COMMIT> -->
<!-- <NO-COMMIT>
  В демо можно сравнить рост рядом с одним якорем: у flow-заметки следующий
  абзац остаётся на месте, а у правого обсуждения с reserve отступ увеличивается
  по мере добавления ответов.
  </NO-COMMIT> -->
`SideBlockEditor` provides this panel to its children. Supply the record's
`data.rootBlockId`; the panel displays that container's children and shares
document history.
It intentionally uses an empty `rootElementId` to select no element tree. Element
IDs must be nonempty, so this scope cannot collide with persisted data; element
reads are empty and writes are rejected, preventing the Page-only side panel from
maintaining canvas cards. Omitted or `null` element roots elsewhere still select
the complete document element tree. This convention depends on empty IDs remaining
invalid; side editors that need canvas elements require a separate supported scope.
Each occurrence has its own selection, while block content, subscriptions and undo
remain owned by the document. The panel is created after mounting and destroyed on
unmount; changing the root creates a new panel for the new subtree. Renderers can use
`getSideBlock(document, id)` to read the current record without constructing a
plugin-data namespace; missing or malformed records return `undefined`.
`SideBlockContent` borrows the same Page surface content as a document page, including
the panel controller, registered layouts, ordinary outline drop placement, empty
drop destination, and host virtualization settings. Apply note padding to
`.rivto-side-block-content` so its open space accepts drops before the first
card and after the last. Dropping into an empty note inserts its first child.
Use `<SideBlockContent emptyContent={<PageAddBlockButton dropZone />} />` for the same
add control as the document Page. The optional `dropZone` appearance gives the empty
surface a dashed button that highlights when the panel can accept a drop.
Pressing the button appends a default writing block in this
panel, places the caret in it, and supports one-step undo. The demo supplies
`canInsert` to recheck note ownership on activation. Custom empty content can
also render inside the receiving surface. The component supplies the compact side
class instead of `.page-surface`, does not register as a cross-journal navigation
root, and leaves trailing creation to the note's existing empty Add control and
normal keyboard or context-menu actions. Its Page roots are wrapped as cards without
changing nested layouts. `SideBlockEditor` mounts the runtime's current extension UI
and updates it when registrations change. Block IDs must be unique within the document.
The panel owns its own selection while borrowing the document editor and its history;
mutations through the panel respect the boundary at its selected root.
The editor's keyboard and context menu add or delete individual items. On narrow screens, these example
notes stack after the document. Note associations are plugin data; their block
subtrees are stored and synchronized by the same document manager as the page, so independent
block edits do not replace the entire note. Open
`/?sideBlocks=1` and use `/comment`, `/side`, or `/full` to create additional examples. The block
context menu also adds notes to the left or right of the clicked block, or creates
a right-side comment thread. Comment threads use the same side layout with
reserved spacing, so the following block moves down as replies are added.

<!-- <NO-COMMIT>
  Переход из card в editor прячет даже SVG-пунктир. Возврат в card показывает
  прежние цвета, а системный запрет движения отключает только анимацию, сохраняя
  сами штрихи.
  </NO-COMMIT> -->
The demo note's top-right controls delete the whole note or open its appearance
settings. Appearance, fill, border color, dashed style, and dash animation are
stored on the document container. Fill and border use the same color swatches as
the block-handle menu, with an additional explicit transparent choice. Borderless editor appearance hides the fill
and border while preserving their settings; reduced-motion preferences disable
the dash animation. The empty note offers an Add block control; populated notes
use the editor's normal keyboard and context-menu block actions.

## Lifecycle and compatibility

<!-- <NO-COMMIT>
  При удалении якоря заметка пропадает с экрана, но её текст остаётся в
  хранилище. Undo возвращает тот же якорь и привязку. Удаление самой заметки с
  её деревом — отдельное действие владельца.
  </NO-COMMIT> -->
Deleting or moving a page anchor does not delete or move its side record or
owned subtree. A missing anchor hides the side item as an orphan; undoing the
anchor deletion makes it visible again. Removing only the association likewise
does not guess whether its root is still shared or needed. Applications that own
an editable item should use the grouped removal shown above when both values are
to be deleted. Undo restores the association and subtree together; independent
block edits use their normal document history entries.

<!-- <NO-COMMIT>
  У старых экспериментальных снимков номер версии совпадает, а форма корней
  другая. Контейнеры из additionalBlocks нужно перенести с прежними ID, иначе
  сохранённые rootBlockId перестанут указывать на содержимое.
  </NO-COMMIT> -->
Snapshots produced by the former experimental branch may contain a schema-v9
`additionalBlocks` field. That field is not part of the selected snapshot
contract and must not be passed through as though it were supported: migrate
the old page roots under a new page root and the old additional roots under its
sibling storage root, preserve their block IDs, and persist the page descriptor
before loading or replicating the document. An ordinary schema-v9 snapshot that
never used `additionalBlocks` can be loaded and then passed once through
`prepareSideBlockPage` before replication. Old lightweight side-block records
remain readable, but they do not become editable records unless their
`data.rootBlockId` points to a container under the prepared storage root.
