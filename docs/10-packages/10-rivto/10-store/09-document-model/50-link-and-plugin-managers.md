# Link и plugin-data managers

Оба manager владеют отдельным root map и предоставляют focused API. Link manager знает только о block endpoints; plugin-data manager не знает schema отдельных плагинов.

## Что такое link

Link — first-class направленная domain-связь между двумя существующими blocks. `from` задаёт source, `to` — destination, а stable `id` позволяет хранить несколько разных связей между одной парой blocks и обращаться к каждой независимо.

Endpoint всегда содержит `blockId` и может содержать `port`. Core проверяет существование blocks, но не интерпретирует port: для одного extension это может быть логический input/output, для другого — именованный anchor. Optional `meta` хранит portable данные связи, например `{ kind: "dependency" }`, label или настройки конкретного plugin-а.

Link не является:

- parent/child отношением — outline hierarchy хранится в `children` и `roots` block manager-а;
- HTML hyperlink — URL обычно является content или prop соответствующего block type;
- canvas connector — визуальная линия является element типа `"connector"` и может связывать spatial elements;
- ссылкой на CRDT map блока — endpoints содержат только stable string IDs.

`DocumentLinkManager` владеет integrity этих отношений: разрешает создание только между имеющимися block payloads, materializes detached links, удаляет records и очищает все связи при удалении или merge endpoint block. Он не рисует связи, не запрещает self-link, не требует уникальности пары endpoints и не интерпретирует направление или metadata — это ответственность вызывающего manager-а/extension.

В clipboard link переносится только тогда, когда операция может сохранить оба endpoint blocks; внешняя половина связи отбрасывается, чтобы в целевом документе не появился dangling ID.

## Как links хранятся в CRDT

```text
rivto.editor.links: CRDTMap<linkId, CRDTMap<LinkStorage>>
  linkId -> CRDTMap
    id   -> string                         (base type, атомарное поле)
    from -> { blockId: string, port?: string } (plain object, атомарное поле)
    to   -> { blockId: string, port?: string } (plain object, атомарное поле)
    meta -> Record<string, BasicType>       (plain object, атомарное поле)
```

**CRDT objects:** root `links` и map отдельной связи. Link record создаётся через `crdt.createDetachedMap<LinkStorage>()` и присоединяется к root по `link.id`.

**Base/plain values:** `id` — base string; `from`, `to` и `meta` — cloned portable plain objects. Они не являются вложенными `CRDTMap`. Поэтому замена `from` является одной операцией для всего endpoint, а изменение отдельного `meta` key текущим manager API потребовало бы создать link заново и заменить whole record. Одновременные изменения разных полей outer link map теоретически имеют отдельную CRDT-гранулярность, но public API предоставляет только `createLink()` с полной записью.

**Detached API:** возвращаемый `Link` целиком plain и clone-ится при чтении. Изменение `link.meta` у результата не меняет storage. Связи содержат block IDs, но не block CRDT objects и не ссылки на их maps. Integrity поддерживается manager-ом: create проверяет endpoints, а block delete/merge вызывает cascading cleanup.

### Гранулярность каждого persisted key link

| Key                  | Live-тип               | Можно изменить                       | Как изменять                                               | Что получает CRDT update                                                                       |
| -------------------- | ---------------------- | ------------------------------------ | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| root `links[linkId]` | `CRDTMap<LinkStorage>` | создать, заменить или удалить record | `createLink`, `removeLink`, snapshot load                  | public `createLink` заменяет значение root key `linkId` новой record map                       |
| `id`                 | `string`               | внутри существующей record — нет     | передаётся в `createLink`                                  | атомарное поле новой record                                                                    |
| `from`               | plain endpoint object  | только через replacement link        | повторный `createLink` с тем же ID                         | весь link record заменяется public API; `from.blockId` и `from.port` не редактируются отдельно |
| `to`                 | plain endpoint object  | только через replacement link        | повторный `createLink`                                     | та же replacement semantics                                                                    |
| `meta`               | plain record           | только через replacement link        | прочитать link, создать новый `meta`, вызвать `createLink` | весь record заменяется; keys `meta` не являются nested shared keys                             |

Например, metadata обновляется так:

```ts
const link = document.links.getLink("dependency-1");
if (link) {
  document.links.createLink({
    ...link,
    meta: { ...link.meta, label: "blocks" },
  });
}
```

Mutation `link.meta.label = "blocks"` без `createLink()` не сохранится, потому что `getLink()` возвращает detached clone. Также нельзя получить live link record из public manager-а. Хотя outer record технически является `CRDTMap`, focused API намеренно рассматривает link как complete value и при update заменяет record целиком.

Каждый `createLink()`/`removeLink()` проходит через `document.transact()`, поэтому создаёт общий document update, синхронизируется providers и учитывается link undo scope. Cascading `removeForBlockIds()` выполняется внутри block transaction, поэтому удаление block и его links наблюдается как одно согласованное изменение.

## `DocumentLinkManager`

Исходник: `core/managers/link-manager/link-manager.ts`.

### Свойство `document`

- **Тип:** `DocumentModel`, приватное `readonly`-свойство конструктора.
- **Значение:** owning model, используемая для endpoint validation и transactions.
- **Исключения при чтении:** отсутствуют.

### Свойство `storage`

- **Тип:** `CRDTMap<Record<IDLink, CRDTMap<LinkStorage>>>`, приватное `readonly`.
- **Значение:** root `rivto.editor.links`.
- **Исключения при чтении:** CRDT adapter errors.

Link manager объявляет собственный `undoScopes`; модель включает эти roots в общую историю.

### `constructor(document)`

- **Аргументы:** `document: DocumentModel`.
- **Создаёт:** link manager над root текущего документа.
- **Исключения:** ошибки `crdt.getMap("rivto.editor.links")`.

### `getLink(id)`

- **Аргументы:** `id: string`.
- **Возвращает:** detached `Link | undefined`.
- **Исключения:** clone/CRDT read errors; non-map top-level value возвращает `undefined`.

Метод не проверяет, что endpoints всё ещё существуют: он materializes каноническую link record как есть. `readLink()` clone-ит endpoint objects и metadata, поэтому caller не может изменить CRDT через возвращённые ссылки.

### `getLinks()`

- **Аргументы:** отсутствуют.
- **Возвращает:** detached `Link[]` в shared map iteration order.
- **Исключения:** clone/materialization или CRDT errors.

Top-level values, которые не являются CRDT maps, пропускаются. Метод не сортирует links и не фильтрует dangling endpoints; нормальный invariant обеспечивают create и cleanup block manager-а, но malformed/внешне записанные данные могут быть возвращены.

### `createLink(link)`

- **Аргументы:** полный `link: Link`.
- **Возвращает:** `void`.
- **Исключения:** `Error("Link endpoints must reference existing blocks")`, если `from.blockId` или `to.blockId` отсутствует; также clone/CRDT errors.

Создаёт `LinkStorage` через `createDetachedMap()`. Существующий record с тем же link ID заменяется; отдельной duplicate validation нет. Endpoints и meta сохраняются как cloned атомарные values.

Проверка `hasBlock()` смотрит наличие payload в block storage, а не placement в tree; это позволяет не отклонять endpoint во время промежуточного concurrent move. В transaction создаётся новая outer map, в неё записываются четыре plain поля, затем root key `link.id` указывает на новую map. При совпадающем ID старая record и её identity заменяются целиком.

```ts
document.links.createLink({
  id: "depends-on",
  from: { blockId: "task-a", port: "output" },
  to: { blockId: "task-b", port: "input" },
  meta: { kind: "dependency" },
});
```

### `removeLink(id)`

- **Аргументы:** link `id: string`.
- **Возвращает:** `void`.
- **Исключения:** transaction/CRDT delete errors.

Missing ID безопасен.

Удаляется только root entry links map. Blocks, elements и plugin data не меняются. Метод всегда открывает document transaction, даже если ID отсутствует.

### `loadLinks(links)`

- **Аргументы:** `links: readonly Link[]`.
- **Возвращает:** `void`.
- **Исключения:** invalid endpoint и create/CRDT errors.

Очищает storage, затем вызывает `createLink()` для каждого значения. Метод должен выполняться после загрузки blocks, как делает `DocumentModelImpl.loadSnapshot()`. Текущая реализация не prevalidates всю коллекцию до `clear()`: invalid later link может оставить частично заменённое состояние, потому что CRDT transaction не откатывает writes.

Каждый link получает новую CRDT record map, то есть identities прежних records не сохраняются; root `links` остаётся тем же объектом. Duplicate IDs во входе разрешены, и последняя запись заменяет предыдущую.

### `removeForBlockIds(blockIds)`

- **Аргументы:** `blockIds: ReadonlySet<string>` удалённых blocks.
- **Возвращает:** `void`.
- **Исключения:** materialization или CRDT delete errors.

Удаляет каждую связь, у которой source или destination входит в set. Block removal и merge вызывают метод внутри своей active transaction.

Метод сам не открывает transaction и рассчитан на вызов owner-ом уже внутри block mutation. Он materializes detached links через `getLinks()`, сравнивает только `from.blockId`/`to.blockId` и удаляет совпавшие root keys. Ports и metadata на решение не влияют.

### `readLink(value)`

- **Аргументы:** `value: CRDTMap<LinkStorage>`.
- **Возвращает:** detached cloned `Link`.
- **Исключения:** clone и CRDT read errors.

Приватный method преобразует ID через `String`, clone endpoints и default meta `{}`.

Он не выполняет schema validation endpoint objects: malformed `from`/`to` может проявиться у consumer-а позже. Отсутствующий `meta` нормализуется в пустой plain object, поэтому materialized `Link` фактически всегда содержит metadata object, хотя public type помечает поле optional.

## `DocumentPluginDataManager`

Исходник: `core/managers/plugin-data-manager/plugin-data-manager.ts`.

### Как хранится document-level plugin data

```text
rivto.editor.plugins: CRDTMap<pluginId, CRDTType>
  pluginId -> primitive | CRDTMap | CRDTArray
```

Данные плагина на уровне документа могут содержать вложенные объекты и массивы. Расширение получает `PluginData` от владельца документа через `document.pluginData.getPluginData(pluginId)`. Все пути внутри этого объекта относятся к одному плагину. Внутренние объекты адаптера остаются в модели документа.

| Операция                                              | Что хранится                 | Что меняется                                                      |
| ----------------------------------------------------- | ---------------------------- | ----------------------------------------------------------------- |
| `data.set([], value)`                                 | Значение по ключу плагина    | Вся запись заменяется за одну транзакцию                          |
| `data.set(["threads", id], value)`                    | Отдельное поле объекта       | Соседние поля сохраняются                                         |
| `data.patch(["threads", id], changes)`                | Поля существующего объекта   | Изменяются только указанные поля                                  |
| `data.delete(["threads", id])`                        | Удаляется одно поле          | Возвращает `true`, если поле существовало                         |
| `data.splice(["order"], index, count, ...items)`      | Элементы списка              | Замена диапазона сохраняет остальные элементы совместного массива |
| `data.get(path)`, `data.get()`, `pluginData.getAll()` | Возвращается отдельная копия | Изменение копии не записывает данные                              |

### Как изменять отдельные свойства плагина

```ts
const comments = document.pluginData.getPluginData("comments");
const thread = ["threads", threadId];
const unsubscribe = comments.subscribe(thread, () => renderThread(comments.get(thread)));

document.history.batchUpdates(() => {
  comments.set([...thread, "resolved"], false);
  comments.splice([...thread, "replies"], 0, 0, { text: "Новый ответ" });
});

unsubscribe();
```

Подписчик получит одно уведомление за транзакцию. Клиенты могут независимо изменять поля уже синхронизированного объекта и вставлять элементы в общий массив. Если два клиента одновременно создают один отсутствующий ключ, они записывают под ним два разных контейнера. Для совместной работы сначала создайте и синхронизируйте общий родительский контейнер.

### Хранилище и жизненный цикл

Конструктор `DocumentPluginDataManager(crdt)` получает адаптер `CRDTDoc` от `DocumentModelImpl`. Менеджер открывает корневую карту `rivto.editor.plugins` и создаёт общий источник уведомлений. Каждому экземпляру `PluginDataImpl` он передаёт ID плагина, карту, доступ к транзакциям и фабрикам контейнеров, а также возможность подписаться на изменения. Создание менеджера может завершиться ошибкой адаптера при получении корневой карты или установке наблюдателя.

Корневая карта входит в историю документа. Менеджер наблюдает за ней вместе с потомками и при уничтожении документа освобождает наблюдателя и подписки. Расширение снимает собственную подписку возвращённой функцией, когда перестаёт использовать данные.

### `getPluginData(pluginId)`

Метод принимает строковый ID, удаляет пробелы по краям и отклоняет пустые и небезопасные имена. Получение объекта `PluginData`, чтение и подписки не создают записей в документе. Объект остаётся связанным с этим ID даже после удаления данных, замены родителя, загрузки снимка или отмены действия.

`PluginPath` — массив строковых ключей и целочисленных позиций с нуля. Ключ `"0"` обращается к полю объекта, а число `0` к позиции массива. Для привязки к стабильному ID используйте поле карты. Пустой путь `[]` обозначает корень данных плагина.

### `PluginDataAdapter<Value>`

Если расширение часто обращается к одной структуре, передайте адаптеру данные плагина и путь один раз. Адаптер копирует путь при создании. Каждый вызов `get()` читает актуальное значение, включая изменения других клиентов и отмену действий.

```ts
import { PluginDataAdapter } from "@chulane/document-model";

type PageRoots = { pageRootId: string; storageRootId: string };

const notes = document.pluginData.getPluginData("notes");
const page = new PluginDataAdapter<PageRoots>(notes, ["page"]);
page.getOrCreate(() => ({ pageRootId, storageRootId }));

page.patch({ pageRootId: nextPageRootId });
const current = page.get();
```

Метод `getOrCreate` вызывает фабрику только при чтении `undefined`. Инициализацию общей структуры согласуйте до начала независимого редактирования на разных клиентах. Тип `Value` задаёт контракт TypeScript, проверка схемы при чтении остаётся у расширения.

Вызов `page.set(value)` заменяет всю структуру по пути `["page"]`. Для независимого редактирования одного поля используйте `page.patch({ pageRootId: id })` или `notes.set(["page", "pageRootId"], id)`.

### `data.get<Value>(path?)`

Возвращает копию значения по пути или всех данных плагина, если путь опущен. При отсутствии значения или несовместимом типе родителя возвращает `undefined`. Значение `null` сохраняется. Карты преобразуются в объекты через `toObject()`, массивы в списки через `toArray()`. По умолчанию `Value` равен `PortableValue` из `@chulane/rivto-utils`. Это строки, числа, логические значения, `null`, массивы и объекты со строковыми ключами, рекурсивно содержащие такие значения. Для конкретной структуры укажите тип, например `data.get<PageRoots>(["page"])`. Тип не проверяет схему при чтении.

Тот же контракт действует для `PluginDataAdapter<Value>`, `set`, вставляемых через `splice` элементов и данных плагинов в снимках документа. Для записи объекта с фиксированными полями используйте `type`, как в примере с `PageRoots`. TypeScript требует от `interface` явной строковой индексной сигнатуры для совместимости с `PortableValue`. При записи сохраняется проверка значений во время исполнения, включая запрет циклических ссылок и нечисловых значений `NaN` и `Infinity`.

### `data.set(path, value)` и `data.delete(path?)`

Запись заменяет одно поле или все данные плагина при пути `[]`. Вложенные объекты и массивы становятся совместно редактируемыми контейнерами. Запись создаёт недостающие объекты. Отложенная запись может восстановить удалённую ветку, поэтому перед ней проверяйте существование записи.

Удаление возвращает `true`, если поле существовало. Без пути удаляются все данные этого плагина. Транзакция удаления создаётся только для существующего поля. Оба метода принимают пути, которые могут проходить через массивы, но заканчиваются строковым ключом либо пусты. Для изменения самой позиции используйте `splice`.

### `data.patch(path, changes)`

Метод проверяет все изменения перед записью и применяет их за одну транзакцию. По указанному пути уже должен существовать объект, иначе метод выбрасывает `TypeError`. Вложенные объекты объединяются рекурсивно. Пропущенные поля сохраняются, отсутствующие вложенные объекты создаются из переданных данных. Значение `null` записывается как есть. Для удаления используйте `delete`. Массив заменяется целиком, для редактирования отдельных элементов используйте `splice`.

Если клиенты получили один и тот же объект `position` через синхронизацию, параллельные изменения `{ position: { x: 1 } }` и `{ position: { y: 2 } }` сохранят обе координаты. При записи одного поля победителя определяет CRDT.

Два независимых вызова `getOrCreate` с одинаковыми данными создают разные карты. То же происходит, если оба клиента впервые добавляют через `patch` один и тот же вложенный объект. Создайте общие карты один раз при создании документа и передайте клиентам полученное состояние CRDT до начала правок. Загрузка одного JSON-снимка отдельно на каждом клиенте создаёт разные карты.

### `data.splice(path, index, deleteCount, ...items)`

Одна транзакция удаляет `deleteCount` элементов с позиции `index`, затем вставляет новые значения в указанном порядке. Чтобы только вставить элементы, передайте ноль в `deleteCount`. Вставка на позиции ноль может создать отсутствующий список. Для добавления в конец используйте текущую длину. При выходе за границы, несовместимом типе или недопустимом значении операция отклоняется до изменения списка.

### `data.subscribe(listener)` и `data.subscribe(path, listener)`

Первая форма наблюдает за всем пространством имён. Обработчик получает за транзакцию один список изменённых путей `readonly PluginPath[]` только своего плагина. Каждый путь начинается внутри плагина. При создании, замене или удалении всего пространства имён приходит `[[]]`. Для вставки или удаления элементов приходит путь самого массива. Порядок путей не отражает последовательность команд.

```ts
const data = document.pluginData.getPluginData("visual");
data.set([], { nodes: { a: { x: 1, y: 2 } } });
const stop = data.subscribe((paths) => {
  for (const path of paths) {
    console.log(path, data.get(path));
  }
});
data.patch(["nodes", "a"], { x: 3 }); // ["nodes", "a", "x"], 3
stop();
```

Вторая форма передаёт обработчику только затронувшие подписку пути, тоже от корня плагина. Например, подписчик `["nodes", "a"]` при изменении поля `x` получит `[["nodes", "a", "x"]]`, а при удалении всех узлов через `delete(["nodes"])` получит `[["nodes"]]`. Она запоминает копию пути и наблюдает за выбранным значением, включая его поддерево и замену предков. Например, `comments.subscribe([...thread, "resolved"], listener)` реагирует на изменение или удаление поля `resolved` и замену всей ветки, но пропускает изменения соседнего поля `replies`.

Вставки и удаления в массиве уведомляют подписчиков всех его позиций. Обработчик вызывается максимум один раз за затронувшую его транзакцию, включая удалённые изменения и операции истории. Прочитайте актуальное значение через `data.get(path)`. Повторный вызов функции отписки безопасен.

### `getAll()`

- **Аргументы:** отсутствуют.
- **Возвращает:** detached `Record<string, PortableValue>`.
- **Исключения:** `toObject`, clone или CRDT conversion errors.

### `load(values)`

- **Аргументы:** `values: Record<string, PortableValue>`.
- **Возвращает:** `void`.
- **Исключения:** clone/conversion, malformed shared maps или transaction errors.

Загрузка снимка сохраняет существующие карты по совпадающим путям, удаляет отсутствующие ключи и заменяет массивы целиком. Валидация отклоняет разреженные массивы и значения `undefined` до начала записи.

### `requireId(pluginId)`

- **Аргументы:** `pluginId: string`.
- **Возвращает:** trimmed non-empty ID.
- **Исключения:** `Error("Plugin data ID is required")`.

Приватный метод удаляет пробелы по краям ID и отклоняет ключи `__proto__`, `constructor` и `prototype` с ошибкой `TypeError`.

### `mergeMap(map, values)`

- **Аргументы:** destination `CRDTMap<Record<string, CRDTType>>`; plain `values: Record<string, PortableValue>`.
- **Возвращает:** `void`.
- **Исключения:** clone/conversion и CRDT iteration/write errors.

Приватный recursive merge сохраняет existing shared child map, если новое значение является non-array object. Missing keys удаляются. Значения проходят проверку до вызова этого метода. Вложенные объекты и массивы в новых полях преобразуются в совместные контейнеры.

## Consumers в проекте

- core `LinkManager` и `Element/Block commands` обращаются к соответствующим document managers;
- block deletion и merge каскадно вызывают `removeForBlockIds()`;
- cross-document clipboard переносит только links, обе endpoints которых входят в copied subtree;
- plugin extensions могут хранить generic document state через `document.pluginData`;
- `DocumentModelImpl` materializes и восстанавливает обе секции snapshot;
- plugin-data tests проверяют namespace isolation, undo и convergence shared maps.
