/* <NO-COMMIT>
 * Привязка живёт в данных плагина всего документа. Полный снимок сохраняет её
 * вместе с шириной, а копирование поддерева якоря в буфер не забирает ID
 * боковой карточки.
 * </NO-COMMIT> */
import type { DocumentModel } from "@chulane/document-model";
import { assertSideBlockWidth, isSideBlockWidth } from "./side-block-width-value";

/* <NO-COMMIT>
 * У каждой карточки свой ключ с префиксом и ID. Две реплики могут впервые
 * добавить по заметке к одному якорю: после обмена останутся обе записи,
 * поскольку участники не заменяли общий массив.
 * </NO-COMMIT> */
/** Prefix for independently collaborative side-block plugin namespaces. */
const SIDE_BLOCKS_PLUGIN_ID = "rivto.side-blocks.";

/* <NO-COMMIT>
 * У ширины отдельный ключ даже после загрузки переносимого снимка.
 * Одновременные правки текста на одной реплике и ширины на другой затрагивают
 * разные записи и после обмена сохраняются обе.
 * </NO-COMMIT> */
/** Keeps resized widths independent of content writes, including after portable snapshot restore. */
const SIDE_BLOCK_WIDTHS_PLUGIN_ID = "rivto.side-block-widths.";

/* <NO-COMMIT>
 * Режим определяет, вправе ли раскладка раздвинуть строки из-за высокой
 * карточки. В режиме flow заметка может тянуться вдоль следующих строк,
 * сохраняя их положение.
 * </NO-COMMIT> */
/** How a side block affects the vertical position of following content. */
export type SideBlockSpacing = "reserve" | "flow";

/* <NO-COMMIT>
 * Значения left и right обозначают физические стороны якоря, в том числе в
 * тексте справа налево. Полноширинный вариант получает ширину от хоста.
 * </NO-COMMIT> */
/** Where the side-block component is displayed relative to the page. */
export type SideBlockPlacement = "left" | "right" | "full";

/* <NO-COMMIT>
 * Запись хранит идентичность карточки отдельно от якоря. Удаление якоря убирает
 * место показа, но оставляет запись доступной по ID, чтобы Undo мог вернуть
 * прежнюю связь.
 * </NO-COMMIT> */
/** Persisted, flat side content associated with one document object. */
export interface SideBlock {
  /* <NO-COMMIT>
   * Один якорь допускает несколько заметок и комментариев. У каждого
   * собственный ID, поэтому изменение ширины или удаление одного не затрагивает
   * остальные.
   * </NO-COMMIT> */
  /** Stable record identity. */
  readonly id: string;
  /* <NO-COMMIT>
   * Раскладка ищет текущее положение объекта по ID. При перестановке строки
   * привязку переписывать не нужно, а временное исчезновение строки из DOM не
   * удаляет данные.
   * </NO-COMMIT> */
  /** Document object ID; missing anchors retain their data until restored or removed. */
  readonly anchorId: string;
  /* <NO-COMMIT>
   * Тип якоря определяет, где проверять его ID при создании: в дереве блоков
   * либо среди элементов холста. Одна строка ID сама не указывает на нужную
   * коллекцию.
   * </NO-COMMIT> */
  /** Document object family containing the anchor. */
  readonly anchorType: "block" | "element";
  /* <NO-COMMIT>
   * Ключ связывает сохранённые данные с рендерером расширения. Запись можно
   * прочесть и без установленного рендерера, а после его регистрации карточка
   * получит представление.
   * </NO-COMMIT> */
  /** Renderer registration selected by the owning extension. */
  readonly type: string;
  /* <NO-COMMIT>
   * Режим определяет, оставляет ли Page место под выросшей карточкой. В
   * частности, выбор full сам по себе не превращает flow в reserve.
   * </NO-COMMIT> */
  /** Whether the block reserves vertical space. */
  readonly spacing: SideBlockSpacing;
  /* <NO-COMMIT>
   * По этому полю выбирается полоса раскладки. Положение привязки одинаково для
   * всех реплик, но её фактическая ширина и координаты зависят от места на
   * экране.
   * </NO-COMMIT> */
  /** Left or right side, or full available editor width. */
  readonly placement: SideBlockPlacement;
  /* <NO-COMMIT>
   * Эта ширина задаётся при создании. Последующий размер хранится отдельно,
   * поэтому отмена изменения может вернуть исходное число либо снова передать
   * выбор раскладке.
   * </NO-COMMIT> */
  /** Preferred side-column width in CSS pixels; full-width placement ignores it. */
  readonly width?: number;
  /* <NO-COMMIT>
   * При перечислении раньше идут более ранние значения Date.now(). Две карточки
   * могут появиться в одну миллисекунду, тогда их относительный порядок
   * определяется ID.
   * </NO-COMMIT> */
  /** Creation timestamp in Unix milliseconds, used with ID for stable ordering. */
  readonly createdAt: number;
  /* <NO-COMMIT>
   * Хранилище проверяет наличие поля data, а за смысл значения отвечает
   * расширение. Например, у редактируемой заметки там ссылка на контейнер с
   * текстом.
   * </NO-COMMIT> */
  /** Portable data interpreted by the registered renderer. */
  readonly data: unknown;
}

/* <NO-COMMIT>
 * ID генерируется для каждой новой записи, время снимается в момент создания.
 * Поэтому две независимо добавленные к одному якорю карточки имеют собственные
 * ключи.
 * </NO-COMMIT> */
/** Fields required to create a side block. */
export interface CreateSideBlockInput {
  /* <NO-COMMIT>
   * Нельзя создать привязку к ещё отсутствующему якорю. После создания
   * повторной проверки при чтении нет: удаление якоря не уничтожает заметку.
   * </NO-COMMIT> */
  /** Existing document block to associate with the side content. */
  readonly anchorId: string;
  /* <NO-COMMIT>
   * Если вид не передан, ищем якорь среди блоков. Для фигуры Edgeless нужно
   * явно выбрать элемент, даже если его ID известен.
   * </NO-COMMIT> */
  /** Anchor family; defaults to block. */
  readonly anchorType?: "block" | "element";
  /* <NO-COMMIT>
   * Набор типов открыт для расширений: достаточно непустого имени после
   * проверки пробельных символов. Наличие рендерера при записи не требуется.
   * </NO-COMMIT> */
  /** Registered renderer type. */
  readonly type: string;
  /* <NO-COMMIT>
   * Данные попадают в запись плагина, отдельную от дерева. Для редактируемого
   * содержимого можно положить сюда ID корня и редактировать его детей обычными
   * командами документа.
   * </NO-COMMIT> */
  /** Side content data accepted by the document's portable-value validation. */
  readonly data: unknown;
  /* <NO-COMMIT>
   * При пропуске записываем reserve. Следующие читатели увидят явный режим,
   * поэтому смогут решить, нужно ли оставлять место под карточкой.
   * </NO-COMMIT> */
  /** Vertical spacing policy; defaults to reserve. */
  readonly spacing?: SideBlockSpacing;
  /* <NO-COMMIT>
   * Если сторону не передали, в запись попадёт right. Перенос якоря в другое
   * место страницы меняет координаты, но сохраняет этот выбор.
   * </NO-COMMIT> */
  /** Layout placement; defaults to right. */
  readonly placement?: SideBlockPlacement;
  /* <NO-COMMIT>
   * Явное число проверяется вместе с остальными полями. При отсутствии числа
   * поле width вообще не создаётся, чтобы унаследованный размер отличался от
   * закреплённого пользователем.
   * </NO-COMMIT> */
  /** Preferred side-column width in CSS pixels. */
  readonly width?: number;
}

/* <NO-COMMIT>
 * Перечисление работает с одним снимком данных всех плагинов. Даже при
 * множестве карточек не требуется адресного чтения ширины для каждой из них.
 * </NO-COMMIT> */
/** Namespace reads borrowed by side-block consumers. */
export interface SideBlockReader {
  /* <NO-COMMIT>
   * Ширину берём из того же снимка, что и запись карточки. Чтение списка не
   * смешивает состояния, полученные двумя отдельными запросами к модели.
   * </NO-COMMIT> */
  /** Reads detached plugin namespaces for side-block listing. */
  readonly pluginData: Pick<DocumentModel["pluginData"], "getAll">;
}

/* <NO-COMMIT>
 * Когда ID уже известен, запросу достаточно двух ключей: записи и ширины.
 * Размер чужих данных плагинов не влияет на число обращений.
 * </NO-COMMIT> */
/** Namespace read borrowed by a single-record lookup. */
interface SideBlockLookup {
  /* <NO-COMMIT>
   * Из ID получаются два точных ключа. Для отсутствующей базовой записи поиск
   * завершается сразу, даже если в документе много записей чужих расширений.
   * </NO-COMMIT> */
  /** Reads a detached record by its namespace. */
  readonly pluginData: Pick<DocumentModel["pluginData"], "get">;
}

/* <NO-COMMIT>
 * Для изменения уже созданной карточки достаточно данных плагина и истории
 * документа. Повторно искать якорь в дереве или на холсте не требуется.
 * </NO-COMMIT> */
/** Reads and replaces a side-block record in document history. */
interface SideBlockWriter {
  /* <NO-COMMIT>
   * При изменении data читается базовая запись, при изменении width — текущая
   * эффективная ширина. Это позволяет сохранить сведения, которых не было в
   * снимке рендерера.
   * </NO-COMMIT> */
  /** Reads and replaces individual namespaces. */
  readonly pluginData: Pick<DocumentModel["pluginData"], "get" | "set">;
  /* <NO-COMMIT>
   * Через эту историю Undo может вернуть исходную ширину, сохранив правку
   * текста, выполненную перед изменением размера.
   * </NO-COMMIT> */
  /** Groups each operation with the document's local history. */
  readonly history: Pick<DocumentModel["history"], "batchUpdates">;
}

/* <NO-COMMIT>
 * Для удаления не требуется искать якорь. Убрать привязку по её ID можно даже
 * после удаления блока или элемента, к которому она относилась.
 * </NO-COMMIT> */
/** Removes a side-block record in document history. */
interface SideBlockDeleter {
  /* <NO-COMMIT>
   * Оба ключа известны по ID карточки. Поэтому при удалении можно очистить и
   * остаток ширины после утраты основной записи без перечисления всех карточек.
   * </NO-COMMIT> */
  /** Deletes one namespace. */
  readonly pluginData: Pick<DocumentModel["pluginData"], "delete">;
  /* <NO-COMMIT>
   * Одной отменой возвращаются и привязка, и последняя выбранная ширина. Без
   * общей группы между шагами Undo карточка могла бы появиться с прежним
   * размером.
   * </NO-COMMIT> */
  /** Groups removal with the document's local history. */
  readonly history: Pick<DocumentModel["history"], "batchUpdates">;
}

/* <NO-COMMIT>
 * Изменения рендерера ограничены записями плагина и историей. Удаление через
 * это хранилище не является командой удаления якоря или поддерева документа.
 * </NO-COMMIT> */
/** Persistence capabilities borrowed by renderers; the caller owns the document. */
export interface SideBlockStorage extends SideBlockWriter {
  /* <NO-COMMIT>
   * Рендерер может изменять и удалять данные карточки. Эти операции не требуют
   * доступа к дереву документа, даже если в data лежит ссылка на его блок.
   * </NO-COMMIT> */
  /** Reads, replaces, and deletes individual namespaces. */
  readonly pluginData: Pick<DocumentModel["pluginData"], "get" | "set" | "delete">;
}

/* <NO-COMMIT>
 * Расширенный контракт нужен лишь при создании: здесь надо разрешить якорь. Для
 * обновления ширины или чтения записи доступ к модели якоря не требуется.
 * </NO-COMMIT> */
/** Anchor lookup and persistence needed to create a side block. */
interface SideBlockDocument extends SideBlockWriter {
  /* <NO-COMMIT>
   * При создании на блочном якоре достаточно проверить присутствие его ID.
   * Глубина дерева под якорем не требует чтения содержимого всего поддерева.
   * </NO-COMMIT> */
  /** Checks whether a block anchor exists. */
  readonly blocks: Pick<DocumentModel["blocks"], "hasBlock">;
  /* <NO-COMMIT>
   * Для якоря вида element проверяется коллекция холста. Совпадающий ID в
   * дереве блоков не заменяет отсутствующую фигуру.
   * </NO-COMMIT> */
  /** Checks whether an element anchor exists. */
  readonly elements: Pick<DocumentModel["elements"], "hasElement">;
}

/* <NO-COMMIT>
 * Для корректной карточки выполняем два адресных чтения. Если базовый ключ
 * отсутствует или повреждён, прекращаем поиск после первого: один ключ ширины
 * не подтверждает существование заметки.
 * </NO-COMMIT> */
/**
 * Reads one valid side-block record and its current width by stable identity.
 *
 * Malformed records and records whose stored identity differs from the requested
 * identity remain in plugin data and are not returned.
 *
 * @param document - Document containing the side-block namespace.
 * @param id - Stable side-block identity to look up.
 * @returns Detached side-block record, or undefined when it is missing or invalid.
 */
export function getSideBlock(document: SideBlockLookup, id: string): SideBlock | undefined {
  const block = getSideBlockRecord(document, id);
  if (!block) {
    return undefined;
  }
  /* <NO-COMMIT>
   * Если отдельный ключ содержит NaN или значение вне диапазона, используем
   * базовую запись. Если в ней ширина тоже не была задана, выбор размера снова
   * остаётся за раскладкой.
   * </NO-COMMIT> */
  const width = document.pluginData.get<unknown>(`${SIDE_BLOCK_WIDTHS_PLUGIN_ID}${id}`);
  return isSideBlockWidth(width) ? { ...block, width } : block;
}

/* <NO-COMMIT>
 * Ключ может указывать на корректный по форме объект с чужим ID. Считаем такой
 * объект отсутствующим, чтобы правка одной заметки не перезаписала данные
 * другой.
 * </NO-COMMIT> */
/**
 * Reads a side-block association without its independent resize override.
 *
 * Content writes preserve the initial width so undoing a resize reveals the original value.
 *
 * @param document - Document containing the side-block namespace.
 * @param id - Stable side-block identity to look up.
 * @returns Detached association, or undefined when it is missing or invalid.
 */
function getSideBlockRecord(document: SideBlockLookup, id: string): SideBlock | undefined {
  const block = document.pluginData.get<unknown>(`${SIDE_BLOCKS_PLUGIN_ID}${id}`);
  return isSideBlock(block) && block.id === id ? block : undefined;
}

/* <NO-COMMIT>
 * Один getAll даёт и записи разных типов, и их размеры. Перебираем снимок один
 * раз для отбора карточек, затем упорядочиваем только отобранные.
 * </NO-COMMIT> */
/**
 * Reads valid side-block records from detached plugin data in stable order.
 *
 * Unknown or malformed records remain in plugin data and are omitted from this view.
 *
 * @param document - Document containing the side-block namespace.
 * @returns Detached side blocks ordered by creation time and ID.
 */
export function getSideBlocks(document: SideBlockReader): SideBlock[] {
  const namespaces = document.pluginData.getAll();
  return Object.entries(namespaces)
    /* <NO-COMMIT>
     * Ключ размера сам по себе не создаёт карточку в списке. Также пропускаем
     * посторонние данные плагинов и записи, ID которых расходится с суффиксом
     * ключа.
     * </NO-COMMIT> */
    .flatMap(([key, value]) => {
      const id = key.startsWith(SIDE_BLOCKS_PLUGIN_ID)
        ? key.slice(SIDE_BLOCKS_PLUGIN_ID.length)
        : undefined;
      if (!id || !isSideBlock(value) || value.id !== id) {
        return [];
      }
      /* <NO-COMMIT>
       * Тот же приоритет ширины, что у чтения по ID, даёт согласованный вид
       * заметки после обмена реплик и после восстановления из снимка.
       * </NO-COMMIT> */
      const width = namespaces[`${SIDE_BLOCK_WIDTHS_PLUGIN_ID}${id}`];
      return [isSideBlockWidth(width) ? { ...value, width } : value];
    })
    /* <NO-COMMIT>
     * Одновременное создание может дать одинаковое время на двух репликах.
     * Сравнение ID разрешает такое совпадение независимо от порядка ключей в
     * полученном снимке.
     * </NO-COMMIT> */
    .sort((left, right) => left.createdAt - right.createdAt || left.id.localeCompare(right.id));
}

/* <NO-COMMIT>
 * Сначала ищем якорь в нужной коллекции и проверяем тип. Если не подходит
 * ширина или режим раскладки, запись также не попадёт в историю документа.
 * </NO-COMMIT> */
/**
 * Creates one independent plugin-data record as a document history operation.
 *
 * @param document - Document owning the anchor, history, and plugin data.
 * @param input - Anchor, renderer type, data, and optional layout policies.
 * @returns The detached newly created side block.
 * @throws If the anchor or type is invalid, or the data is not portable.
 */
export function createSideBlock(
  document: SideBlockDocument,
  input: CreateSideBlockInput,
): SideBlock {
  const anchorType = input.anchorType ?? "block";
  const exists =
    anchorType === "block"
      ? document.blocks.hasBlock(input.anchorId)
      : document.elements.hasElement(input.anchorId);
  if (!exists || !input.type.trim()) {
    throw new Error("Side blocks require an existing anchor and a nonempty type");
  }
  /* <NO-COMMIT>
   * Задаём ID каждой карточке независимо от якоря и записываем режим и сторону
   * явно. Ширину, в отличие от них, можно оставить унаследованной от раскладки.
   * </NO-COMMIT> */
  const block: SideBlock = {
    id: crypto.randomUUID(),
    anchorId: input.anchorId,
    anchorType,
    type: input.type,
    spacing: input.spacing ?? "reserve",
    placement: input.placement ?? "right",
    ...(input.width === undefined ? {} : { width: input.width }),
    createdAt: Date.now(),
    data: input.data,
  };
  if (!isSideBlock(block)) {
    throw new Error("Invalid side-block layout");
  }
  const key = `${SIDE_BLOCKS_PLUGIN_ID}${block.id}`;
  /* <NO-COMMIT>
   * После записи возвращаем значение, прочитанное через API документа. В группе
   * истории находится новый ключ карточки, поэтому отмена создания сохраняет
   * якорь.
   * </NO-COMMIT> */
  document.history.batchUpdates(() => document.pluginData.set(key, block));
  return document.pluginData.get<SideBlock>(key)!;
}

/* <NO-COMMIT>
 * Правка содержимого не копирует отдельную ширину в базовую запись. Поэтому
 * Undo изменения размера возвращает старую ширину и сохраняет последний текст.
 * </NO-COMMIT> */
/**
 * Replaces the portable content of an existing side block.
 *
 * @param document - Document owning the record and history.
 * @param id - Stable side-block ID.
 * @param data - New portable renderer data.
 * @returns Whether the record existed and was updated.
 * @throws If the data cannot be stored as a portable value.
 */
export function updateSideBlockData(document: SideBlockWriter, id: string, data: unknown): boolean {
  const key = `${SIDE_BLOCKS_PLUGIN_ID}${id}`;
  const block = getSideBlockRecord(document, id);
  if (!block) {
    return false;
  }
  /* <NO-COMMIT>
   * Берём поля из актуальной базовой записи. Даже если ширина уже обновлена
   * отдельно, замена data не запишет её поверх исходного значения в базовом
   * ключе.
   * </NO-COMMIT> */
  document.history.batchUpdates(() => document.pluginData.set(key, { ...block, data }));
  return true;
}

/* <NO-COMMIT>
 * Сначала проверяем само число. Для NaN получим ошибку даже при неизвестном ID,
 * а корректная ширина для отсутствующей карточки вернёт false.
 * </NO-COMMIT> */
/**
 * Replaces one side block's preferred column width without changing its current content.
 *
 * A resize writes a separate namespace so data and layout fields can change
 * concurrently on another peer or while a gesture is active. The record is read
 * inside the history batch and equal widths avoid a history write.
 *
 * @param document - Document owning the record and history.
 * @param id - Stable side-block ID.
 * @param width - Preferred width in CSS pixels within the supported range.
 * @returns Whether the record still existed; missing records are not recreated.
 * @throws If width is not a finite supported CSS-pixel value or persistence rejects the record.
 */
export function updateSideBlockWidth(
  document: SideBlockWriter,
  id: string,
  width: number,
): boolean {
  assertSideBlockWidth(width, "Side-block width");
  const key = `${SIDE_BLOCK_WIDTHS_PLUGIN_ID}${id}`;
  /* <NO-COMMIT>
   * Повтор уже действующей ширины считается успехом без новой записи. При
   * отличии меняется только ключ размера: предшествующая правка содержимого не
   * войдёт в Undo этого изменения.
   * </NO-COMMIT> */
  return document.history.batchUpdates(() => {
    const block = getSideBlock(document, id);
    if (!block) {
      return false;
    }
    if (block.width !== width) {
      document.pluginData.set(key, width);
    }
    return true;
  });
}

/* <NO-COMMIT>
 * Явное удаление карточки убирает привязку и переопределение ширины. Вложенное
 * дерево, на которое могло ссылаться data, эта операция не обходит и не
 * удаляет.
 * </NO-COMMIT> */
/**
 * Removes one side block and its width override without affecting its anchor or neighboring records.
 *
 * @param document - Document owning the record and history.
 * @param id - Stable side-block ID.
 * @returns Whether a record was removed.
 */
export function deleteSideBlock(document: SideBlockDeleter, id: string): boolean {
  /* <NO-COMMIT>
   * Чистим отдельный ключ ширины, даже если основной записи уже нет.
   * Возвращаемый флаг при этом описывает именно удаление карточки.
   * </NO-COMMIT> */
  return document.history.batchUpdates(() => {
    const removed = document.pluginData.delete(`${SIDE_BLOCKS_PLUGIN_ID}${id}`);
    document.pluginData.delete(`${SIDE_BLOCK_WIDTHS_PLUGIN_ID}${id}`);
    return removed;
  });
}

/* <NO-COMMIT>
 * Проверяем конечное время создания, тип якоря, допустимые режимы и ширину.
 * Поле data должно присутствовать, но его содержимое остаётся в ведении
 * конкретного типа карточки.
 * </NO-COMMIT> */
/**
 * Checks the structural fields required to safely render a stored record.
 *
 * @param value - Detached, untrusted plugin-data value.
 * @returns Whether the value has the supported side-block structure.
 */
function isSideBlock(value: unknown): value is SideBlock {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const block = value as Record<string, unknown>;
  return (
    typeof block.id === "string" &&
    !!block.id &&
    typeof block.anchorId === "string" &&
    !!block.anchorId &&
    (block.anchorType === "block" || block.anchorType === "element") &&
    typeof block.type === "string" &&
    !!block.type.trim() &&
    (block.spacing === "reserve" || block.spacing === "flow") &&
    (block.placement === "left" || block.placement === "right" || block.placement === "full") &&
    (block.width === undefined || isSideBlockWidth(block.width)) &&
    typeof block.createdAt === "number" &&
    Number.isFinite(block.createdAt) &&
    "data" in block
  );
}
