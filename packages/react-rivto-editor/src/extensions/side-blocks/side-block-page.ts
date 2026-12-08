/* <NO-COMMIT>
 * Заметка состоит из дерева обычных блоков и отдельной привязки к якорю.
 * Поэтому её текст можно редактировать по ID через тот же редактор, а
 * копирование одного якоря не захватывает соседнюю заметку.
 * </NO-COMMIT> */
import type { BlockInput, DocumentModel } from "@chulane/document-model";
import type { ReactEditorApi } from "../../editor/types";
import {
  createSideBlock,
  type SideBlock,
  type SideBlockPlacement,
  type SideBlockSpacing,
} from "./side-blocks-store";
import { isSideBlockWidth } from "./side-block-width-value";

/* <NO-COMMIT>
 * При открытии документа проверяем тип блока по сохранённому ID. Если на этом
 * месте оказался обычный контейнер, его дети не должны внезапно стать основной
 * страницей.
 * </NO-COMMIT> */
/** Native container whose children are the authored page roots. */
export const SIDE_BLOCK_PAGE_TYPE = "rivto.side-block-page";
/* <NO-COMMIT>
 * У хранилища свой корневой тип: его дети владеют деревьями заметок. Основная
 * панель начинается у соседнего корня страницы, поэтому эти дети не попадают в
 * её список строк.
 * </NO-COMMIT> */
/** Native container whose children are document-owned side-note containers. */
export const SIDE_BLOCK_STORAGE_TYPE = "rivto.side-block-storage";

/* <NO-COMMIT>
 * Под одним ключом документа сохраняем адреса обоих корней. После загрузки
 * снимка порядок корневых блоков сам по себе ничего не говорит об их роли.
 * </NO-COMMIT> */
/** Namespaced document pointer to the extension-owned root topology. */
const SIDE_BLOCK_PAGE_PLUGIN_ID = "rivto.side-block-page";

/* <NO-COMMIT>
 * Пара описывает устройство одного документа. Панели и повторная подготовка
 * используют те же ID, в том числе после сохранения и загрузки снимка.
 * </NO-COMMIT> */
/** Stable identities of the authored page and its side-note storage sibling. */
export interface SideBlockPage {
  /* <NO-COMMIT>
   * При подготовке под этот узел попадают прежние корни авторского документа.
   * Их собственные ID сохраняются, поэтому старые ссылки на строки остаются
   * рабочими.
   * </NO-COMMIT> */
  /** Root whose children are displayed by the main Page panel. */
  readonly pageRootId: string;
  /* <NO-COMMIT>
   * Каждый непосредственный ребёнок хранилища служит контейнером отдельной
   * заметки. При добавлении второй заметки к тому же якорю её текст не
   * смешивается с детьми первой.
   * </NO-COMMIT> */
  /** Sibling root whose children own editable side-note subtrees. */
  readonly storageRootId: string;
}

/* <NO-COMMIT>
 * Служебные корни надо создать с зарегистрированными процессорами блоков.
 * Перенести уже существующие корни можно через модель: ограничения на
 * перетаскивание пользователем к подготовке документа не относятся.
 * </NO-COMMIT> */
/** Narrow editor operations used only by one-time page preparation. */
interface SideBlockPagePreparer {
  /* <NO-COMMIT>
   * Сначала запоминаем порядок старых корней, затем импортируем оба новых.
   * Каждый новый блок проходит обычную обработку создания ровно один раз.
   * </NO-COMMIT> */
  /** Root reads and atomic forest import used by schema initialization. */
  readonly blocks: Pick<ReactEditorApi["blocks"], "getRootIds" | "importForest">;
  /* <NO-COMMIT>
   * После подготовки первый Undo должен отменить действие пользователя.
   * Разбиение документа на страницу и хранилище требуется всем панелям и потому
   * исключается из локальной истории.
   * </NO-COMMIT> */
  /** Existing history used to group imported roots, hierarchy, and metadata outside local undo. */
  readonly history: Pick<ReactEditorApi["history"], "batchUpdatesWithoutHistory">;
  /* <NO-COMMIT>
   * Перенос старых корней и публикация пары ID обращаются к модели того же
   * редактора, чей менеджер создал новые блоки.
   * </NO-COMMIT> */
  /**
   * Reads the fixed document model borrowed by this editor.
   *
   * @returns The document that owns both the block hierarchy and side metadata.
   */
  getDocument(): SideBlockPagePreparationDocument;
}

/* <NO-COMMIT>
 * Новую заметку создаёт пользователь, поэтому операция входит в историю. Для
 * этой операции нужны проверка пути от якоря и обычная вставка целого
 * поддерева.
 * </NO-COMMIT> */
/** Narrow editor operations used only by editable side-block creation. */
interface EditableSideBlockEditor {
  /* <NO-COMMIT>
   * Контейнер и все переданные дети проходят зарегистрированные процессоры при
   * обычной вставке. Отдельная обработка детей здесь применила бы
   * преобразование второй раз.
   * </NO-COMMIT> */
  /** Parent reads and ordinary insertion through the configured creation pipeline. */
  readonly blocks: Pick<ReactEditorApi["blocks"], "getParentId" | "insertBlock">;
  /* <NO-COMMIT>
   * Один Undo снимает и боковую привязку, и дерево контейнера. Redo возвращает
   * прежние ID, поэтому привязка снова открывает тот же текст.
   * </NO-COMMIT> */
  /** Existing document history used to group the container and side record. */
  readonly history: Pick<ReactEditorApi["history"], "batchUpdates">;
  /* <NO-COMMIT>
   * Адреса страницы и хранилища читаем из документа, которому будет
   * принадлежать привязка. ID контейнера имеет смысл только в пределах этой
   * модели.
   * </NO-COMMIT> */
  /**
   * Reads the fixed document model borrowed by this editor.
   *
   * @returns The document that owns the prepared topology and new side block.
   */
  getDocument(): EditableSideBlockDocument;
}

/* <NO-COMMIT>
 * Для раскладки нужны якорь и настройки, а для редактирования нужен контейнер с
 * детьми. У них разные ID и разные места хранения в одном документе.
 * </NO-COMMIT> */
/** Input for a document-owned editable side block. */
export interface CreateEditableSideBlockInput {
  /* <NO-COMMIT>
   * Подходит и глубоко вложенная строка страницы. Сама страница, её соседнее
   * хранилище и существующие заметки под ним не могут стать якорем этой
   * операции.
   * </NO-COMMIT> */
  /** Existing authored block inside the prepared page. */
  readonly anchorId: string;
  /* <NO-COMMIT>
   * Это ключ рендерера боковой карточки. Тип контейнера Page передаётся
   * отдельно, поэтому несколько видов карточек могут редактировать одинаковые
   * деревья блоков.
   * </NO-COMMIT> */
  /** Registered side-block renderer type. */
  readonly type: string;
  /* <NO-COMMIT>
   * При reserve раскладка может раздвинуть строки ради заметки. При flow
   * следующие строки сохраняют место. Если режим пропущен, при создании
   * записывается reserve.
   * </NO-COMMIT> */
  /** Vertical spacing policy; defaults to reserve. */
  readonly spacing?: SideBlockSpacing;
  /* <NO-COMMIT>
   * Сторона относится к якорю и не меняет родителя контейнера. При пропуске
   * карточка создаётся справа, а full поручает её ширину раскладке.
   * </NO-COMMIT> */
  /** Layout placement; defaults to right. */
  readonly placement?: SideBlockPlacement;
  /* <NO-COMMIT>
   * При пропуске ширины карточка наследует размер раскладки. Явное число
   * проверяется до создания дерева, даже если полноширинный режим сейчас
   * скрывает ручку.
   * </NO-COMMIT> */
  /** Preferred side-column width in CSS pixels. */
  readonly width?: number;
  /* <NO-COMMIT>
   * Вход может содержать собственные ID контейнера и детей. Привязка получает
   * ID из результата обычной вставки, поэтому открывает именно созданное
   * дерево.
   * </NO-COMMIT> */
  /** Ordinary block subtree inserted as one child of the storage root. */
  readonly container: BlockInput;
}

/* <NO-COMMIT>
 * У обычной карточки смысл data определяет её тип. Здесь результат заведомо
 * содержит ID корня: его можно сразу передать вложенной панели как границу
 * списка.
 * </NO-COMMIT> */
/** Side-block record whose data points to its document-owned container. */
export interface EditableSideBlock extends SideBlock {
  /* <NO-COMMIT>
   * По этому ID вложенная панель читает актуальных детей из модели. Правка
   * второго абзаца заметки не требует заново сохранять её привязку.
   * </NO-COMMIT> */
  /** Stable document container rendered by the side panel. */
  readonly data: { readonly rootBlockId: string };
}

/* <NO-COMMIT>
 * Для распознавания подготовленной страницы достаточно прочесть пару ID, типы
 * узлов и положение в иерархии. Это позволяет проверять и документ,
 * восстановленный из снимка.
 * </NO-COMMIT> */
/** Document reads required to validate the persisted topology pointer. */
interface SideBlockPageDocument {
  /* <NO-COMMIT>
   * Метаданные могут пережить удаление блока или его перенос под другого
   * родителя. Поэтому проверяем и существование каждого узла нужного типа, и
   * его положение в корнях.
   * </NO-COMMIT> */
  /** Reads referenced topology blocks and their current parents. */
  readonly blocks: Pick<DocumentModel["blocks"], "getBlockNode" | "getParentId">;
  /* <NO-COMMIT>
   * При подключении реплики достаточно прочитать существующую пару. Право
   * создавать служебные узлы и публиковать её нужно только тому, кто впервые
   * готовит документ.
   * </NO-COMMIT> */
  /** Reads the extension-owned topology namespace. */
  readonly pluginData: Pick<DocumentModel["pluginData"], "get">;
}

/* <NO-COMMIT>
 * Перенос существующих корней меняет иерархию модели напрямую. Запись об
 * устройстве документа появляется после сверки результата с исходным списком.
 * </NO-COMMIT> */
/** Additional writes used only while initializing the topology. */
interface SideBlockPagePreparationDocument extends SideBlockPageDocument {
  /* <NO-COMMIT>
   * moveBlocks действует на уже существующие записи, поэтому сохраняет ID детей
   * и их поддеревьев. Сверяем фактических детей страницы до публикации
   * метаданных.
   * </NO-COMMIT> */
  /** Moves authored roots and verifies their resulting page order. */
  readonly blocks: SideBlockPageDocument["blocks"] &
    Pick<DocumentModel["blocks"], "moveBlocks" | "getChildIds">;
  /* <NO-COMMIT>
   * Хост сохраняет пару после подготовки до подключения репликации. Иначе два
   * независимых инициатора могли бы создать конкурирующие наборы корней до
   * обмена данными.
   * </NO-COMMIT> */
  /** Reads and publishes the topology namespace after hierarchy initialization. */
  readonly pluginData: Pick<DocumentModel["pluginData"], "get" | "set">;
}

/* <NO-COMMIT>
 * Создание заметки читает служебные корни и сохраняет запись для раскладки
 * через одну модель документа. Это связывает состояние иерархии с записью в той
 * же истории.
 * </NO-COMMIT> */
/** Topology reads combined with the exact capabilities delegated to side-block creation. */
type EditableSideBlockDocument = SideBlockPageDocument & Parameters<typeof createSideBlock>[0];

/* <NO-COMMIT>
 * Удаление либо перенос служебного корня делает ранее сохранённую пару
 * непригодной. Чтение вернёт undefined, поэтому панель не откроет произвольное
 * поддерево по устаревшей ссылке.
 * </NO-COMMIT> */
/**
 * Reads a valid extension-owned page and storage topology.
 *
 * Metadata is accepted only when both referenced blocks still exist with their
 * reserved types as distinct document roots. Malformed or stale metadata is left
 * untouched so callers can report it instead of silently adopting another tree.
 *
 * @param document - Document containing the topology metadata and blocks.
 * @returns Validated page and storage root IDs, or undefined when unavailable.
 */
export function getSideBlockPage(document: SideBlockPageDocument): SideBlockPage | undefined {
  const value = document.pluginData.get<unknown>(SIDE_BLOCK_PAGE_PLUGIN_ID);
  if (!isSideBlockPage(value)) {
    return undefined;
  }
  const page = document.blocks.getBlockNode(value.pageRootId);
  const storage = document.blocks.getBlockNode(value.storageRootId);
  /* <NO-COMMIT>
   * Даже существующие блоки правильного типа не образуют нужную пару, если один
   * из них вложен в другой. Оба должны оставаться разными корнями документа.
   * </NO-COMMIT> */
  if (
    value.pageRootId === value.storageRootId ||
    page?.type !== SIDE_BLOCK_PAGE_TYPE ||
    storage?.type !== SIDE_BLOCK_STORAGE_TYPE ||
    document.blocks.getParentId(page.id) !== null ||
    document.blocks.getParentId(storage.id) !== null
  ) {
    return undefined;
  }
  return value;
}

/* <NO-COMMIT>
 * Валидная сохранённая пара завершает подготовку до импорта и переноса.
 * Повторное открытие не добавляет новый уровень вокруг прежних строк и не
 * запускает их обработку создания.
 * </NO-COMMIT> */
/**
 * Creates the extension-owned page and storage roots around current authored roots.
 *
 * Repeated calls on the same synchronized document return the stored topology.
 * The host must perform the first call once before starting replication; concurrent
 * first calls on disconnected peers cannot elect one topology from CRDT metadata.
 * Existing authored root identities and order are retained under the page root.
 * The initialization transaction is excluded from user undo history.
 *
 * @param editor - Editor whose current document roots become page children.
 * @returns Stable page and storage root identities.
 * @throws If existing metadata is malformed, reserved types are unavailable, or a
 * delegated block operation rejects the topology.
 */
export function prepareSideBlockPage(editor: SideBlockPagePreparer): SideBlockPage {
  const document = editor.getDocument();
  const existing = getSideBlockPage(document);
  if (existing) {
    return existing;
  }
  /* <NO-COMMIT>
   * При отсутствии ключа документ можно подготовить впервые. Если ключ уже
   * занят повреждённой парой, прекращаем работу до импорта: повторный перенос
   * мог бы вложить прежнее хранилище в авторскую страницу.
   * </NO-COMMIT> */
  if (document.pluginData.get(SIDE_BLOCK_PAGE_PLUGIN_ID) !== undefined) {
    throw new Error("Side-block page metadata is invalid");
  }

  /* <NO-COMMIT>
   * Снимаем список старых корней до импорта служебных. Пустой список допустим:
   * в таком документе появятся два пустых корня, а перенос не понадобится.
   * </NO-COMMIT> */
  const authoredRootIds = editor.blocks.getRootIds();
  /* <NO-COMMIT>
   * На пустом документе всё равно создаём страницу и хранилище. На заполненном
   * в эту же группу входят перенос и запись адресов. Открытие документа не
   * добавляет пользовательского шага Undo.
   * </NO-COMMIT> */
  return editor.history.batchUpdatesWithoutHistory(() => {
    const { roots } = editor.blocks.importForest([
      { type: SIDE_BLOCK_PAGE_TYPE },
      { type: SIDE_BLOCK_STORAGE_TYPE },
    ]);
    const [page, storage] = roots;
    if (!page || !storage) {
      throw new Error("Side-block topology roots were not created");
    }
    if (authoredRootIds.length) {
      /* <NO-COMMIT>
       * Переносим авторские блоки на уровне модели. Даже если расширение
       * запрещает перемещать абзацы мышью, подготовка сможет сохранить их под
       * новой страницей с теми же ID и в том же порядке.
       * </NO-COMMIT> */
      document.blocks.moveBlocks(
        /* <NO-COMMIT>
         * Старые корни переносим как упорядоченную группу. Существующие блоки
         * не создаются повторно, поэтому их ссылки и вложенный текст не требуют
         * переназначения ID.
         * </NO-COMMIT> */
        authoredRootIds.map((id) => ({ id, targetId: page.id, position: "inside" })),
      );
      const pageChildIds = document.blocks.getChildIds(page.id);
      if (
        pageChildIds.length !== authoredRootIds.length ||
        /* <NO-COMMIT>
         * Длина сама по себе не обнаружит обмен двух строк местами. Адреса
         * служебных корней можно публиковать, только когда список детей
         * страницы поэлементно совпал с прежним порядком.
         * </NO-COMMIT> */
        pageChildIds.some((id, index) => id !== authoredRootIds[index])
      ) {
        throw new Error("Authored roots were not retained under the side-block page");
      }
    }
    /* <NO-COMMIT>
     * После проверки порядка публикуем ссылки на оба корня вместе. Реплика,
     * получившая данные документа, сможет найти авторские строки и хранилище по
     * той же паре ID.
     * </NO-COMMIT> */
    const topology = { pageRootId: page.id, storageRootId: storage.id };
    document.pluginData.set(SIDE_BLOCK_PAGE_PLUGIN_ID, topology);
    return topology;
  });
}

/* <NO-COMMIT>
 * Текст живёт в дереве хранилища и доступен обычным операциям редактора.
 * Привязка содержит лишь ID его контейнера. Обе части сохраняются в снимке и
 * восстанавливаются вместе с детьми.
 * </NO-COMMIT> */
/**
 * Creates an editable document subtree and its side-block record in one undo item.
 *
 * The prepared page and anchor are checked before block or plugin-data writes.
 * Ordinary insertion runs the container through the editor's complete creation
 * pipeline inside the history batch and retains supplied block IDs.
 *
 * @param editor - Borrowed editor for the prepared document.
 * @param input - Anchor, renderer, layout, and ordinary container subtree.
 * @returns The new side-block record with its created container root ID.
 * @throws If the page is unprepared, the anchor is outside the authored page,
 * layout input is invalid, or delegated preparation or persistence fails.
 */
export function createEditableSideBlock(
  editor: EditableSideBlockEditor,
  input: CreateEditableSideBlockInput,
): EditableSideBlock {
  const document = editor.getDocument();
  const topology = getSideBlockPage(document);
  if (!topology) {
    throw new Error("Prepare the side-block page before creating editable side blocks");
  }
  /* <NO-COMMIT>
   * Отклоняем внешний якорь до входа в историю и вставки контейнера. Так
   * неверный адрес не оставит в хранилище пустую заметку без привязки.
   * </NO-COMMIT> */
  if (!isAuthoredPageDescendant(editor, input.anchorId, topology.pageRootId)) {
    throw new Error("Editable side blocks require an anchor inside the prepared page");
  }
  assertSideBlockLayout(input);

  /* <NO-COMMIT>
   * Внутри одной группы сначала вставляем дерево, затем сохраняем его
   * фактический ID в привязке. При Undo исчезают обе части заметки, при Redo к
   * тем же детям снова ведёт та же ссылка.
   * </NO-COMMIT> */
  return editor.history.batchUpdates(() => {
    const root = editor.blocks.insertBlock(input.container, { parentId: topology.storageRootId });
    const sideBlock = createSideBlock(document, {
      anchorId: input.anchorId,
      type: input.type,
      spacing: input.spacing,
      placement: input.placement,
      width: input.width,
      data: { rootBlockId: root.id },
    });
    return { ...sideBlock, data: { rootBlockId: root.id } };
  });
}

/* <NO-COMMIT>
 * Якорь должен иметь путь вверх к странице хотя бы из одного ребра. Удалённый
 * ID даст undefined, независимый корень даст null, а сама страница не проходит
 * как собственный потомок.
 * </NO-COMMIT> */
/**
 * Checks whether a block is below the hidden authored-page root.
 *
 * @param editor - Hierarchy reader for the current document.
 * @param anchorId - Candidate visible page block.
 * @param pageRootId - Prepared page boundary that must contain the anchor.
 * @returns Whether walking current parents reaches the page root.
 */
function isAuthoredPageDescendant(
  editor: Pick<EditableSideBlockEditor, "blocks">,
  anchorId: string,
  pageRootId: string,
): boolean {
  /* <NO-COMMIT>
   * Повтор одного предка означает, что подъём зациклился. Прерываем поиск с
   * отказом, если до этого не встретили корень страницы, иначе некорректный
   * якорь мог бы задержать создание заметки навсегда.
   * </NO-COMMIT> */
  const visited = new Set<string>();
  let current = editor.blocks.getParentId(anchorId);
  while (current !== undefined && current !== null && !visited.has(current)) {
    if (current === pageRootId) {
      return true;
    }
    visited.add(current);
    current = editor.blocks.getParentId(current);
  }
  return false;
}

/* <NO-COMMIT>
 * Проверяем и режим, и сторону, и ширину ещё до открытия группы истории.
 * Например, ширина ниже допустимой не должна оставить контейнер, для которого
 * затем не удастся создать запись раскладки.
 * </NO-COMMIT> */
/**
 * Validates layout fields that createSideBlock would otherwise reject after insertion.
 *
 * @param input - Candidate renderer and optional layout fields.
 * @returns The input is safe to combine with a newly inserted container.
 * @throws If a runtime caller supplies an empty type or unsupported layout value.
 */
function assertSideBlockLayout(input: CreateEditableSideBlockInput): void {
  if (
    !input.type.trim() ||
    (input.spacing !== undefined && input.spacing !== "reserve" && input.spacing !== "flow") ||
    (input.placement !== undefined &&
      input.placement !== "left" &&
      input.placement !== "right" &&
      input.placement !== "full") ||
    (input.width !== undefined && !isSideBlockWidth(input.width))
  ) {
    throw new Error("Invalid editable side-block layout");
  }
}

/* <NO-COMMIT>
 * Сначала требуем два непустых строковых ID. Только затем читаем блоки: сама
 * форма объекта ещё не подтверждает, что страница и хранилище существуют и
 * остаются корнями.
 * </NO-COMMIT> */
/**
 * Checks the opaque plugin value before dereferencing topology identities.
 *
 * @param value - Detached plugin-data value.
 * @returns Whether both required root identities are nonempty strings.
 */
function isSideBlockPage(value: unknown): value is SideBlockPage {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const pageRootId = Reflect.get(value, "pageRootId");
  const storageRootId = Reflect.get(value, "storageRootId");
  return (
    typeof pageRootId === "string" &&
    !!pageRootId &&
    typeof storageRootId === "string" &&
    !!storageRootId
  );
}
