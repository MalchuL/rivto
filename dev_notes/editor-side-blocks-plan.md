<!-- <NO-COMMIT>
  В плане различаются две задачи: сохранить заметку вместе с документом и
  показать её рядом с конкретной строкой Page. Один и тот же блок может
  встречаться ещё и во встраивании, где боковой колонки быть не должно.
  </NO-COMMIT> -->
# Editor side blocks

## Goal

<!-- <NO-COMMIT>
  На публичной странице Riddled видны ответы возле текста и рисунки под ним.
  Закрытая рабочая область не даёт оснований приписывать образцу конкретные
  правила переноса, истории или выделения.
  </NO-COMMIT> -->
Add a generic editor feature for content displayed beside document blocks.
Comments are the first intended use and appear on the right. The layout belongs
to the editor view and must not change embedded views. Use the experience at
https://www.riddled.ai/ as a visual reference. Its public landing page shows
responses beside writing and drawings beneath it; the actual writing view
redirects to sign-in, so its detailed interaction has not been verified.

<!-- <NO-COMMIT>
  Строке комментария может хватить собственной формы. Для дерева с абзацами,
  Bento или таблицей нужны обычные ID, команды и процессоры блоков. Тогда
  содержимое доступно и после закрытия панели.
  </NO-COMMIT> -->
Side blocks may be lightweight components or ordinary document-owned block
subtrees. Editable side content uses the normal block editor and public React
extension helpers; the feature remains generic rather than tied to comments or
to an AI-specific editing API.

## Persistence and layout

<!-- <NO-COMMIT>
  В pluginData сохраняется адрес якоря. У лёгкой карточки там же может лежать
  текст, а у редактируемой rootBlockId ведёт в обычное дерево: изменение одного
  ребёнка не переписывает содержимое всей заметки.
  </NO-COMMIT> -->
<!-- <NO-COMMIT>
  Политика высоты отделена от ширины. Даже full с flow может закрыть следующий
  абзац. Если рост заметки должен отодвигать последующие строки, нужен reserve.
  </NO-COMMIT> -->
<!-- <NO-COMMIT>
  Две заметки у одного якоря должны пережить одновременное создание. При
  копировании самого блока новые привязки не возникают, а Undo удаления
  исходного якоря должно вернуть старые заметки на экран.
  </NO-COMMIT> -->
- Persist each flat side-block association in document plugin data. Lightweight
  records may keep portable content there. Editable records store
  `data.rootBlockId` and keep their content in ordinary document blocks.
- Allow placement parameters to select either behavior: reserve vertical space
  and push following document blocks down, or extend beside subsequent blocks
  without changing their positions. Support content occupying a whole line when
  configured, even if that interrupts the editor's normal flow.
- Provide a way for extensions to render their own side-block components. The
  comments experience is one consumer, not the owner of the layout mechanism.
- Preserve persisted changes through document snapshots, collaboration, and undo.
  Check the concurrency characteristics of the chosen plugin-data record shape.
- Define anchor deletion, movement, copying, and multiple side blocks explicitly
  during implementation. Avoid silently losing persisted side content.

## Existing code and reference

<!-- <NO-COMMIT>
  Ветка comments полезна описанием действий с обсуждением. Там место для ответов
  измеряла сама панель комментариев. Для разных типов карточек и новой Page это
  обязанность общей раскладки.
  </NO-COMMIT> -->
<!-- <NO-COMMIT>
  Один ID может одновременно виднеться на странице и во встраивании или
  исчезнуть из DOM при прокрутке. Геометрию нужно брать у смонтированной строки
  нужной панели, данные при этом сохраняются.
  </NO-COMMIT> -->
- `origin/vs/comments` contains an initial comments implementation and is a
  reference for the intended experience and existing comment operations. Do not
  copy it as the implementation of this feature.
- That branch stores threads in document plugin data and renders a sibling
  sidebar. Its positioning and row-spacing code is specific to comments and
  targets an older Page layout.
- Embeddings do not use this plugin data. Read and render it as part of the
  editor view; embeddings do not need side-block support.
- Page supports nested blocks and optional root virtualization. Alignment and
  interaction need to account for mounted occurrences and their lifecycle.
- Plugin-data reads return detached portable values, and its field operations
  provide independently collaborative sibling records. Lightweight components
  can update their own data through the document API; editable components use
  ordinary `editor.blocks` operations against their persisted container.

## Implementation and verification

### Same-document scoped page

<!-- <NO-COMMIT>
  Повторная инициализация на другой реплике до получения корней создаст другие
  ID для тех же ролей. Поэтому инициатор публикует одну пару, а участник при
  открытии читает её из синхронизированного документа.
  </NO-COMMIT> -->
The selected design uses one ordinary block tree rather than a second root-list
contract. `prepareSideBlockPage(editor)` creates and persists
`{ pageRootId, storageRootId }` as two reserved document roots. The page root
owns authored page blocks; its sibling storage root owns editable side roots.
The host performs this setup for a new document before replication; replicas
call `getSideBlockPage(document)` and must not create competing roots.

<!-- <NO-COMMIT>
  Страница и хранилище находятся на одном уровне полного документа. Первый
  видимый абзац получают среди его детей. Дети корня хранилища видны только
  через документ или отдельную панель заметки.
  </NO-COMMIT> -->
The full-document manager sees both reserved roots and all descendants. The
normal Page panel uses `pageRootId`, so its root IDs contain only visible page blocks.
Each editable side record stores its container as `data.rootBlockId`; that
container is a sibling outside the page panel and is displayed through its own
scoped panel. IDs remain unique across the full document.

<!-- <NO-COMMIT>
  Одна отмена создания должна убрать и ссылку у якоря, и контейнер заметки.
  Последующие правки её детей попадают в обычную историю. Совместное удаление
  двух частей явно группирует владелец.
  </NO-COMMIT> -->
`createEditableSideBlock(editor, { anchorId, type, placement, spacing,
container })` accepts an ordinary `BlockInput`, creates the container and
association in one history batch, and returns the record. Editing agents use the
public React helpers only for page preparation, discovery, and paired creation.
They append, update, list, and remove content through ordinary `editor.blocks`
methods and group association-plus-subtree removal with
`editor.history.batchUpdates`; there are no AI-specific block methods.

<!-- <NO-COMMIT>
  Удалённый якорь может вернуться с тем же ID после Undo, поэтому его пропажа
  оставляет данные заметки доступными в снимке. Снятие привязки отдельно также
  не даёт права удалять произвольное поддерево.
  </NO-COMMIT> -->
Snapshots persist both complete root trees in schema-v9 `blocks` and the page
descriptor and side associations in `pluginData`. Deleting an anchor leaves the
association and side subtree as a hidden orphan so undo can restore visibility.
Removing an association alone does not delete its subtree; an owning
application deletes both in one history batch when that is intended.

<!-- <NO-COMMIT>
  По одному номеру schema-v9 эти снимки различить нельзя. Если есть
  additionalBlocks, бывшие дополнительные корни нужно перенести с прежними ID,
  чтобы ссылки заметок разрешились и после загрузки.
  </NO-COMMIT> -->
The former experimental branch's schema-v9 `additionalBlocks` field is not part
of this contract. Such branch snapshots require an explicit migration that
preserves block IDs and persists the page descriptor before load or
replication: old page roots become children of the new page root, and old
additional roots become children of its sibling storage root. Ordinary
schema-v9 snapshots that never used that field can be loaded and prepared once
before replication.

<!-- <NO-COMMIT>
  В браузере важны положение следующего абзаца при росте заметки, ввод в
  отдельную панель и возврат карточки после прокрутки к виртуализированному
  якорю. Эти свойства не видны из одного снимка документа.
  </NO-COMMIT> -->
1. Keep the persisted record and extension registration contract small: flat
   side content, anchors, rendering, and spacing, with narrow lifecycle and
   consumer interfaces.
2. Implement the editor-owned layout for both spacing modes, including resizing,
   scrolling, multiple side items, nested anchors, and virtualized rows. Keep
   side controls independent of the document surface's selection behavior.
3. Use `createEditableSideBlock` for the editable example and the shared
   mechanism for comments on the right. Preserve the intended comment
   operations and handle canvas comments separately where Page geometry does
   not apply.
4. Test persistence, collaboration, undo and anchor lifecycle at the appropriate
   layer. Use browser tests for actual editing, layout, selection, both spacing
   modes, and the absence of side content in embeddings. Cover Chromium and
   Firefox and follow the repository's Playwright worker and retry rules.
5. Follow the mandatory Rivto performance-testing workflow: capture an
   appropriate baseline, exercise the real demo at normal size and `?repeat=200`,
   and report timings and any remaining limitations. Review API ownership and
   cleanup separately from behavioral tests.

## Implementation

<!-- <NO-COMMIT>
  Для одновременного создания привязок используются независимые записи, а для
  ответов ветки — отдельные поля сообщений. На холсте обсуждения показаны в
  отдельной панели вне преобразования координат Page.
  </NO-COMMIT> -->
The optional React side-block extension renders registered components in the
page editor. Records use independent document plugin namespaces, so concurrently
created records merge even when no prior side data exists. A record names a
block or element anchor, a renderer type, its portable data, spacing policy, and
placement. Editable records point to ordinary same-document containers. The page
layout supports right-side and full-width content, reserved space and flow, and
mounted virtualized anchors.
The comments extension uses the shared page layout and a separate canvas
sidebar. Messages use independently collaborative fields within a thread map.

<!-- <NO-COMMIT>
  Перемещение сохраняет ID якоря и его заметку. Копия получает другой ID.
  Встраивание показывает прежний блок, но его команды и раскладка там повторно
  не устанавливаются.
  </NO-COMMIT> -->
Moving an anchor preserves its association. Copying a normal block does not copy
its side records. Deleting an anchor retains the records so an undo can restore
the association; callers can explicitly remove unwanted orphan records. The
`EditorEmbed` occurrence neither displays the layout nor offers its slash
commands. See `packages/react-rivto-editor/docs/side-blocks.md` for the public
registration, persistence, and layout contract and the demo URL.
