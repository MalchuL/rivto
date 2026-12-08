/* <NO-COMMIT>
 * Ветка хранится как боковая запись с якорем, а её сообщения — под отдельным
 * ключом документа. На Page компонент размещается рядом со строкой, на холсте
 * все обсуждения собирает отдельная панель.
 * </NO-COMMIT> */
import {
  useCallback,
  useMemo,
  useState,
  useSyncExternalStore,
  type ComponentType,
  type ReactNode,
} from "react";
import type { DocumentModel } from "@chulane/document-model";
import { Check, MessageSquare, Pencil, RotateCcw, Trash2 } from "lucide-react";
import { useReactPanel } from "../../hooks";
import type { ReactEditorExtension } from "../../managers";
import {
  createSideBlock,
  deleteSideBlock,
  updateSideBlockData,
  type SideBlock,
} from "../side-blocks/side-blocks-store";
import { useSideBlocks } from "../side-blocks/use-side-blocks";
import type { SideBlockRendererProps } from "../side-layout/side-layout";
import { useEdgelessSelection } from "../built-ins/selection/edgeless-runtime";

/* <NO-COMMIT>
 * Сохранённое имя используется сразу в двух местах: Page находит по нему
 * зарегистрированный компонент, а список Edgeless отбирает обсуждения среди
 * всех боковых записей.
 * </NO-COMMIT> */
/** Persisted side-block type for a comment thread. */
export const COMMENT_SIDE_BLOCK_TYPE = "comment";
/* <NO-COMMIT>
 * К префиксу добавляется ID ветки. Поэтому каждая ветка получает отдельную
 * карту, а каждый ответ — собственное поле внутри неё; удаление одной карты не
 * затрагивает соседнее обсуждение.
 * </NO-COMMIT> */
/** Prefix for thread-specific namespaces whose fields hold comment messages. */
const COMMENT_MESSAGES_PLUGIN_ID = "rivto.comment-messages.";

/* <NO-COMMIT>
 * Подписка общая для документа, но снимок читается только для выбранной ветки.
 * Обновление соседней ветки не должно заново разбирать те же сообщения.
 * </NO-COMMIT> */
/** Reads a thread's messages and observes document changes. */
interface CommentMessageReader {
  /* <NO-COMMIT>
   * По ключу карты читаются сразу все сообщения с их текущим содержимым. Ещё
   * пустая ветка может содержать только служебный признак создания.
   * </NO-COMMIT> */
  /** Reads one detached message namespace. */
  readonly pluginData: Pick<DocumentModel["pluginData"], "get">;
  /* <NO-COMMIT>
   * Изменение приходит и при применении правок другой реплики, и при отмене
   * локальной операции. Хук перечитает карту без отдельного обработчика для
   * каждого источника.
   * </NO-COMMIT> */
  /**
   * Observes document changes while this reader is mounted.
   *
   * @param listener - Callback invoked after document data changes.
   * @returns Disposer removing this listener.
   */
  readonly subscribe: DocumentModel["subscribe"];
}

/* <NO-COMMIT>
 * Форма публикует новое поле, редактор заменяет поле по прежнему ID. Обеим
 * операциям достаточно записи и группы истории; удаление карты им не требуется.
 * </NO-COMMIT> */
/** Writes one message through document history. */
interface CommentMessageWriter {
  /* <NO-COMMIT>
   * При разных ID ответы попадают в разные поля одной существующей карты.
   * Одновременная публикация не вынуждает одну реплику заменить список, только
   * что дополненный другой.
   * </NO-COMMIT> */
  /** Replaces one independently collaborative message field. */
  readonly pluginData: Pick<DocumentModel["pluginData"], "setField">;
  /* <NO-COMMIT>
   * При первом сообщении в ту же группу попадает выбор его корнем ветки. Отмена
   * не должна оставлять в карточке ссылку на сообщение, которое только что
   * исчезло.
   * </NO-COMMIT> */
  /** Groups changes in document history. */
  readonly history: Pick<DocumentModel["history"], "batchUpdates">;
}

/* <NO-COMMIT>
 * При удалении ответа список убирает его собственное поле. Для удаления первого
 * сообщения у него есть отдельная операция, снимающая всю ветку.
 * </NO-COMMIT> */
/** Writes or deletes individual messages. */
interface CommentMessageStorage extends CommentMessageWriter {
  /* <NO-COMMIT>
   * Каждая строка имеет собственный ключ, поэтому удаление одного ответа
   * оставляет в карте и сообщения других авторов, и служебное поле создания.
   * </NO-COMMIT> */
  /** Replaces or deletes one message field. */
  readonly pluginData: Pick<DocumentModel["pluginData"], "setField" | "deleteField">;
}

/* <NO-COMMIT>
 * Удаление обсуждения очищает карту целиком, в том числе поля, которые текущий
 * рендерер пропустил как повреждённые. Для этого не нужно перечислять
 * отображённые сообщения.
 * </NO-COMMIT> */
/** Removes a thread's message namespace through document history. */
interface CommentThreadDeleter {
  /* <NO-COMMIT>
   * Имя удаляемой карты включает ID ветки. Удаляются сразу все ответы этой
   * ветки, даже если на экране их уже не видно; карты других обсуждений
   * остаются доступны.
   * </NO-COMMIT> */
  /** Deletes the thread's message namespace. */
  readonly pluginData: Pick<DocumentModel["pluginData"], "delete">;
  /* <NO-COMMIT>
   * Запись привязки и словарь ответов находятся под разными ключами. Группа
   * истории позволяет восстановить их вместе, когда пользователь отменит
   * удаление ветки.
   * </NO-COMMIT> */
  /** Groups thread and message removal in document history. */
  readonly history: Pick<DocumentModel["history"], "batchUpdates">;
}

/* <NO-COMMIT>
 * Для создания ветки проверяется якорь соответствующего вида. Затем документ
 * получает и боковую привязку, и пустую карту, в которой смогут независимо
 * появляться ответы.
 * </NO-COMMIT> */
/** Anchor and storage operations needed to create a thread. */
interface CommentThreadCreator {
  /* <NO-COMMIT>
   * Доступ к pluginData нужен и общей фабрике боковых записей, и инициализации
   * карты сообщений. Оба набора данных должны оказаться в документе, которому
   * принадлежит якорь.
   * </NO-COMMIT> */
  /** Reads and writes side records and initializes the message map. */
  readonly pluginData: Pick<DocumentModel["pluginData"], "get" | "set" | "setField">;
  /* <NO-COMMIT>
   * Пользователь создаёт одну ветку. Объединение записей позволяет отменить её
   * появление вместе со служебным полем сообщений.
   * </NO-COMMIT> */
  /** Groups thread and message-map creation in document history. */
  readonly history: Pick<DocumentModel["history"], "batchUpdates">;
  /* <NO-COMMIT>
   * При блочном якоре проверяется существование блока в документе. Наличие
   * одноимённого элемента на холсте само по себе такую привязку не
   * подтверждает.
   * </NO-COMMIT> */
  /** Checks block anchors. */
  readonly blocks: Pick<DocumentModel["blocks"], "hasBlock">;
  /* <NO-COMMIT>
   * Для графического якоря нужен существующий элемент Edgeless. Это позволяет
   * поместить обсуждение у выделенной фигуры, не выдавая её за текстовый блок.
   * </NO-COMMIT> */
  /** Checks canvas element anchors. */
  readonly elements: Pick<DocumentModel["elements"], "hasElement">;
}

/* <NO-COMMIT>
 * Вместе с текстом сохраняются ID и имя автора на момент отправки. Стандартному
 * представлению не требуется искать автора в списке текущих участников.
 * </NO-COMMIT> */
/** Optional host-provided identity recorded on new comments. */
export interface CommentAuthor {
  /* <NO-COMMIT>
   * ID хранится вместе с именем, даже если у двух собеседников подписи совпали.
   * В интерфейсе стандартного сообщения отображается именно имя.
   * </NO-COMMIT> */
  /** Stable host account ID. */
  readonly id: string;
  /* <NO-COMMIT>
   * Имя копируется в сообщение при публикации. Показ старой подписи не требует
   * наличия текущего профиля в настройках расширения.
   * </NO-COMMIT> */
  /** Display name captured when a message is created. */
  readonly name: string;
}

/* <NO-COMMIT>
 * Идентификатор сообщения служит ключом самостоятельного поля, поэтому правка
 * одной реплики и добавление другого ответа не требуют перезаписывать всю
 * ветку.
 * </NO-COMMIT> */
/** One independently stored message belonging to a comment thread. */
export interface CommentMessage {
  /* <NO-COMMIT>
   * ID различает сообщения даже при одной миллисекунде публикации. Он же
   * позволяет изменить текст под прежним ключом и сохранить место строки в
   * React.
   * </NO-COMMIT> */
  /** Stable message ID. */
  readonly id: string;
  /* <NO-COMMIT>
   * При чтении сверяется ID ветки внутри записи с ID открытого обсуждения. Так
   * чужое сообщение не покажется здесь, даже если попало в эту карту.
   * </NO-COMMIT> */
  /** Side-block ID of the containing thread. */
  readonly threadId: string;
  /* <NO-COMMIT>
   * При отправке и сохранении правки удаляются пробелы по краям. Переносы строк
   * внутри текста сохраняются и видны при чтении сообщения.
   * </NO-COMMIT> */
  /** Plain-text message content. */
  readonly content: string;
  /* <NO-COMMIT>
   * Время берётся у клиента при публикации. Для одинаковых времён есть
   * дополнительная сортировка по ID, а сохранённый корень выводится раньше
   * ответов.
   * </NO-COMMIT> */
  /** Time of creation in Unix milliseconds. */
  readonly createdAt: number;
  /* <NO-COMMIT>
   * Отсутствие профиля означает анонимное сообщение. Его текст сохраняет своё
   * место среди ответов, а строка имени при показе пропускается.
   * </NO-COMMIT> */
  /** Author captured at creation, when supplied by the host. */
  readonly author?: CommentAuthor;
}

/* <NO-COMMIT>
 * Настройка автора относится к стандартной форме отправки. Собственный
 * компонент хоста целиком заменяет стандартную ветку и получает обычные
 * свойства боковой карточки.
 * </NO-COMMIT> */
/** Options for the comments extension. */
export interface CommentsOptions {
  /* <NO-COMMIT>
   * Стандартная форма получает автора из настроек при создании сообщения. Смена
   * настроек для новых сообщений не переписывает уже сохранённые подписи.
   * </NO-COMMIT> */
  /** Optional author for messages created by this editor. */
  readonly author?: CommentAuthor;
  /* <NO-COMMIT>
   * Один компонент может обслуживать обе поверхности. Для удаления показанной
   * ветки ему достаточно переданного remove, независимо от того, где расположен
   * якорь.
   * </NO-COMMIT> */
  /** Optional thread renderer used in page and canvas views; defaults to the built-in thread. */
  readonly component?: ComponentType<SideBlockRendererProps>;
}

/* <NO-COMMIT>
 * Если хост передал компонент, фабрика возвращает тот же объект. Его можно
 * зарегистрировать для Page и передать обёртке Edgeless, сохранив один контракт
 * и идентичность типа React.
 * </NO-COMMIT> */
/**
 * Creates a comment renderer for the shared side-block presentation.
 *
 * Thread and message records use separate plugin-data fields. Concurrent edits to
 * distinct messages therefore do not replace the whole thread's message list.
 *
 * @param options - Optional author and replacement thread component.
 * @returns A renderer to register under COMMENT_SIDE_BLOCK_TYPE.
 */
export function createCommentSideBlockRenderer(options: CommentsOptions = {}) {
  if (options.component) {
    return options.component;
  }
  /* <NO-COMMIT>
   * Обёртка нужна только стандартной ветке: она добавляет автора к свойствам
   * карточки. Собственный компонент хоста вызывается без этой дополнительной
   * обёртки.
   * </NO-COMMIT> */
  /**
   * Renders a comment thread using this installation's author identity.
   *
   * @param props - Current thread record and its persistence operations.
   * @returns Editable comment thread controls.
   */
  function CommentRenderer(props: SideBlockRendererProps) {
    return <CommentThread {...props} author={options.author} />;
  }
  return CommentRenderer;
}

/* <NO-COMMIT>
 * Slash-команда создаёт запись даже без зарегистрированного Page-компонента.
 * Для показа у строки хост подключает рендерер к общему реестру; Edgeless
 * получает собственную обёртку здесь.
 * </NO-COMMIT> */
/**
 * Registers the slash command that creates comment side blocks.
 *
 * The host also registers a renderer under COMMENT_SIDE_BLOCK_TYPE with
 * the SideLayoutRegistry shared with the page layout. The command uses the
 * invoking panel's document.
 *
 * @param options - Optional author for default messages and replacement thread component.
 * @returns An extension registering the comment command and canvas sidebar.
 */
export function commentsExtension(options: CommentsOptions = {}): ReactEditorExtension {
  const CommentComponent = createCommentSideBlockRenderer(options);
  /* <NO-COMMIT>
   * Панель с включённым корневым блоком используется во вложенном
   * представлении. Исходный холст остаётся видимым, но рядом с каждой такой
   * копией не появляется ещё один список обсуждений.
   * </NO-COMMIT> */
  /* <NO-COMMIT>
   * На основной поверхности холст и список становятся соседями. Панорамирование
   * и масштабирование содержимого не должны двигать редактор комментария вместе
   * с графическими элементами.
   * </NO-COMMIT> */
  /**
   * Keeps canvas comments outside the transformed canvas and its selection root.
   *
   * @param props - The existing canvas subtree.
   * @param props.children - Existing canvas and extensions.
   * @returns Canvas with a comment sidebar, or its unchanged embedded view.
   */
  function CanvasCommentsBoundary({ children }: { readonly children?: ReactNode }) {
    const panel = useReactPanel();
    if (panel.blocks.includeRoot) {
      return children;
    }
    return <CanvasComments component={CommentComponent}>{children}</CanvasComments>;
  }
  return {
    id: "comments",
    /* <NO-COMMIT>
     * Команда и обёртка регистрируются в разных каталогах редактора. Каждая
     * возвращает свою функцию снятия, чтобы отключение обсуждений убрало обе
     * точки входа.
     * </NO-COMMIT> */
    setup: (editor) => {
      const releaseSidebar = editor.surfaces.registerEditorWrapper(
        CanvasCommentsBoundary,
        "edgeless",
      );
      const releaseCommand = editor.slashCommands.register({
        id: "comment.create",
        title: "Comment",
        group: "Actions",
        keywords: ["discussion", "reply"],
        /* <NO-COMMIT>
         * Команда проверяет режим блочной панели, исключает панели с включённым
         * корнем и требует реального блока документа. Иначе меню могло бы
         * предложить ветку с неподходящим якорем.
         * </NO-COMMIT> */
        isAvailable: ({ reactPanel, blockId }) =>
          reactPanel.getSurfaceType() === "block" &&
          !reactPanel.blocks.includeRoot &&
          reactPanel.editor.getDocument().blocks.hasBlock(blockId),
        /* <NO-COMMIT>
         * ID берётся из контекста вызова команды. Поэтому обсуждение
         * привязывается к строке, где пользователь открыл меню, даже если в
         * документе есть блок с таким же текстом.
         * </NO-COMMIT> */
        execute: ({ reactPanel, blockId }) => {
          createCommentThread(reactPanel.editor.getDocument(), blockId, "block");
        },
      });
      /* <NO-COMMIT>
       * При снятии исчезают slash-команда и панель Edgeless. Обёртку Page и
       * регистрацию типа комментария освобождают их собственные владельцы; уже
       * сохранённые ветки можно показать снова.
       * </NO-COMMIT> */
      return () => {
        releaseCommand();
        releaseSidebar();
      };
    },
  };
}

/* <NO-COMMIT>
 * Обёртка получает два независимых компонента интерфейса: исходный холст и
 * представление ветки, выбранное при установке расширения. Списку не нужно
 * знать устройство самого холста.
 * </NO-COMMIT> */
/** Props for the independent canvas comments sidebar. */
interface CanvasCommentsProps {
  /* <NO-COMMIT>
   * Исходное поддерево холста помещается в соседнюю ячейку. Кнопки и поля
   * сообщения остаются за пределами преобразуемой области и её выделения.
   * </NO-COMMIT> */
  /** Existing canvas subtree. */
  readonly children?: ReactNode;
  /* <NO-COMMIT>
   * Здесь может находиться компонент хоста. Он получает для каждой ветки тот же
   * снимок и операции, которые передала бы оболочка Page.
   * </NO-COMMIT> */
  /** Thread renderer selected when the extension was created. */
  readonly component: ComponentType<SideBlockRendererProps>;
}

/* <NO-COMMIT>
 * Выделение определяет адрес новой ветки, а не содержимое списка. Даже при
 * пустом выделении пользователь может прочитать и удалить прежние обсуждения.
 * </NO-COMMIT> */
/**
 * Renders comment threads alongside the canvas and can anchor one to its selection.
 *
 * @param props - Canvas content and selected thread renderer.
 * @param props.children - Existing canvas subtree.
 * @param props.component - Component rendering each persisted thread.
 * @returns Canvas and independently interactive comments sidebar.
 */
function CanvasComments({ children, component: CommentComponent }: CanvasCommentsProps) {
  const { editor } = useReactPanel();
  const document = editor.getDocument();
  const selection = useEdgelessSelection();
  const sideBlocks = useSideBlocks(document);
  /* <NO-COMMIT>
   * Фильтр смотрит на тип записи. Поэтому в списке на холсте доступна и ветка,
   * начатая у строки Page; смена выделенной фигуры не отфильтровывает прежние
   * обсуждения.
   * </NO-COMMIT> */
  const threads = sideBlocks.filter((block) => block.type === COMMENT_SIDE_BLOCK_TYPE);
  const selected = selection.active
    /* <NO-COMMIT>
     * Если выделений несколько, используется первый ID, всё ещё принадлежащий
     * элементу документа. Без активного выделения или после исчезновения всех
     * его элементов кнопка недоступна.
     * </NO-COMMIT> */
    ? selection.items.find((id) => document.elements.hasElement(id))
    : undefined;
  return (
    <div className="rivto-canvas-comments">
      <div className="rivto-canvas-comments-content">{children}</div>
      <aside
        className="rivto-canvas-comments-sidebar"
        data-comment-sidebar
        data-edgeless-ui
        aria-label="Comments"
      >
        <div className="rivto-comment-actions">
          <strong>Comments</strong>
          <button
            type="button"
            disabled={!selected}
            /* <NO-COMMIT>
             * Кнопка передаёт тип element вместе с выбранным ID. Создатель
             * ветки проверит наличие самого элемента перед записью привязки.
             * </NO-COMMIT> */
            onClick={() => {
              if (selected) {
                createCommentThread(document, selected, "element");
              }
            }}
          >
            Comment on selection
          </button>
        </div>
        {/* <NO-COMMIT>
         * Ключом служит ID обсуждения. После удаления одной ветки незавершённый
         * ввод в соседнем компоненте не переезжает в другую строку списка.
         * </NO-COMMIT> */}
        {threads.map((block) => (
          <CommentComponent
            key={block.id}
            block={block}
            /* <NO-COMMIT>
             * Обновление компонента привязано к ID показанной ветки. Даже если
             * пользователь переключил выделение на другую фигуру, кнопки
             * старого обсуждения продолжают менять прежнюю запись.
             * </NO-COMMIT> */
            update={(data) => updateSideBlockData(document, block.id, data)}
            /* <NO-COMMIT>
             * Пользовательский рендерер может вызвать remove напрямую и убрать
             * свою ветку из списка. Очистка отдельной карты сообщений остаётся
             * обязанностью компонента, который её ведёт.
             * </NO-COMMIT> */
            remove={() => deleteSideBlock(document, block.id)}
          />
        ))}
      </aside>
    </div>
  );
}

/* <NO-COMMIT>
 * Сначала появляется открытая карточка даже без текста. Благодаря этому поле
 * первого сообщения можно показать немедленно, а публикация уже получает
 * готовый ID ветки.
 * </NO-COMMIT> */
/**
 * Creates a thread and its shared message map as one history operation.
 *
 * The thread is placed on the right and reserves vertical space in page views.
 * The caller retains ownership of the document.
 *
 * @param document - Document owning the anchor and comments.
 * @param anchorId - Existing block or element ID.
 * @param anchorType - Family of the anchored object.
 * @returns The newly persisted thread record.
 * @throws If the anchor does not exist or plugin data cannot be stored.
 */
export function createCommentThread(
  document: CommentThreadCreator,
  anchorId: string,
  anchorType: "block" | "element",
): SideBlock {
  /* <NO-COMMIT>
   * Группа истории включает и привязку к проверенному якорю, и создание карты
   * сообщений. Одна лишь пустая боковая запись не обеспечивает слияния первых
   * ответов.
   * </NO-COMMIT> */
  return document.history.batchUpdates(() => {
    const thread = createSideBlock(document, {
      anchorId,
      anchorType,
      type: COMMENT_SIDE_BLOCK_TYPE,
      data: { resolved: false },
    });
    /* <NO-COMMIT>
     * Реплики, получившие ветку до первого ответа, уже разделяют одну карту.
     * Если обе напишут одновременно, разные ID займут в ней разные поля.
     * Создание карты только при первом вводе оставило бы две конкурирующие
     * карты.
     * </NO-COMMIT> */
    // Materialize this map with the thread so concurrent first replies merge.
    document.pluginData.setField(`${COMMENT_MESSAGES_PLUGIN_ID}${thread.id}`, "created", true);
    return thread;
  });
}

/* <NO-COMMIT>
 * Стандартная ветка принимает те же операции, что и компонент хоста.
 * Дополнительный профиль нужен только её форме отправки и не входит в контракт
 * раскладки.
 * </NO-COMMIT> */
/** Props for a comment side-block component. */
interface CommentThreadProps extends SideBlockRendererProps {
  /* <NO-COMMIT>
   * Профиль из настроек применяется к новым сообщениям. В одной ветке поэтому
   * могут соседствовать ответы разных авторов и сообщения без подписи.
   * </NO-COMMIT> */
  /** Optional identity copied to new messages. */
  readonly author?: CommentAuthor;
}

/* <NO-COMMIT>
 * Закрытие ветки меняет только данные карточки. Сообщения остаются под прежними
 * ключами и снова доступны для ответа после открытия обсуждения.
 * </NO-COMMIT> */
/** Persistent thread state, separate from its independently stored messages. */
interface CommentThreadData {
  /* <NO-COMMIT>
   * Закрытая ветка продолжает показывать текст и действия удаления. Статус
   * скрывает форму ответа и кнопку начала новой правки сообщения.
   * </NO-COMMIT> */
  /** Whether replies and editing are disabled. */
  readonly resolved: boolean;
  /* <NO-COMMIT>
   * Закреплённый ID позволяет вывести исходное сообщение первым, даже если у
   * ответа более раннее время на часах другой реплики.
   * </NO-COMMIT> */
  /** Stable first-message identity, omitted before the first submission. */
  readonly rootMessageId?: string;
}

/* <NO-COMMIT>
 * Читаем статус и корень из привязки, а текст — из карты сообщений этой ветки.
 * Поэтому переключение статуса не требует перезаписывать ни одного ответа.
 * </NO-COMMIT> */
/**
 * Shows one thread and edits its independent message records.
 *
 * @param props - Side-block operations and optional author.
 * @param props.block - Persisted thread anchor and state.
 * @param props.update - Replaces the thread state.
 * @param props.remove - Removes the thread record.
 * @param props.author - Identity copied onto new messages.
 * @returns A thread with message, reply, resolve, and delete controls.
 */
function CommentThread({ block, update, remove, author }: CommentThreadProps) {
  const { editor } = useReactPanel();
  const document = editor.getDocument();
  const messagesId = `${COMMENT_MESSAGES_PLUGIN_ID}${block.id}`;
  const thread = readThreadData(block);
  const messages = useCommentMessages(document, messagesId, block.id);
  const ordered = orderCommentMessages(messages, thread.rootMessageId);
  const resolved = thread.resolved;

  /* <NO-COMMIT>
   * Кнопка в заголовке и удаление первой видимой строки должны убрать одни и те
   * же данные. Обе получают действие, в котором уже связаны ID карты и удаление
   * боковой карточки.
   * </NO-COMMIT> */
  const deleteThread = () => deleteCommentThread(document, messagesId, remove);

  return (
    <section
      className="rivto-comment"
      data-comment-thread-id={block.id}
      data-comment-resolved={resolved}
      aria-label="Comment thread"
    >
      <CommentHeader
        resolved={resolved}
        /* <NO-COMMIT>
         * При закрытии и повторном открытии в данных остаётся выбранный корень.
         * Иначе после смены статуса более ранний по часам ответ мог бы стать
         * первым сообщением.
         * </NO-COMMIT> */
        onToggle={() => update({ ...thread, resolved: !resolved })}
        onDelete={deleteThread}
      />
      <CommentMessages
        document={document}
        messagesId={messagesId}
        messages={ordered}
        resolved={resolved}
        deleteThread={deleteThread}
      />
      {/* <NO-COMMIT>
       * При закрытии форма размонтируется вместе с локальным черновиком. Уже
       * отправленные ответы остаются видны; повторное открытие создаст пустое
       * поле ввода.
       * </NO-COMMIT> */}
      {!resolved && (
        <CommentComposer
          document={document}
          messagesId={messagesId}
          threadId={block.id}
          author={author}
          hasMessages={messages.length > 0}
          /* <NO-COMMIT>
           * Корневым назначается ID, полученный при публикации в пустую ветку.
           * Если два клиента начали одновременно, у карточки останется одно
           * поле корня, но тексты могут сохраниться оба.
           * </NO-COMMIT> */
          onFirstMessage={(id) => update({ ...thread, rootMessageId: id })}
        />
      )}
    </section>
  );
}

/* <NO-COMMIT>
 * Заголовку достаточно двух действий и текущего статуса. Кнопку удаления можно
 * показать сразу после создания пустой карточки, ещё до загрузки текста.
 * </NO-COMMIT> */
/** Actions and state shown in a comment thread's header. */
interface CommentHeaderProps {
  /* <NO-COMMIT>
   * Доступная операция всегда обратна текущему состоянию: открытую ветку можно
   * завершить, а завершённую — снова открыть для ответов.
   * </NO-COMMIT> */
  /** Whether the thread is resolved. */
  readonly resolved: boolean;
  /* <NO-COMMIT>
   * Одна кнопка меняет статус в обе стороны. При повторном открытии той же
   * ветки форма ответа снова доступна под существующими сообщениями.
   * </NO-COMMIT> */
  /**
   * Toggles the thread's resolved state.
   *
   * @returns Completes the state update.
   */
  readonly onToggle: () => void;
  /* <NO-COMMIT>
   * Кнопка в заголовке удаляет обсуждение целиком, в том числе из пустой
   * карточки, где ещё нет строки первого сообщения с собственной кнопкой
   * удаления.
   * </NO-COMMIT> */
  /**
   * Deletes the thread and its messages.
   *
   * @returns Completes thread deletion.
   */
  readonly onDelete: () => void;
}

/* <NO-COMMIT>
 * Доступное имя кнопки описывает следующее действие: у завершённой ветки это
 * Reopen. Тот же текст используется для подсказки, даже когда на кнопке видна
 * только иконка.
 * </NO-COMMIT> */
/**
 * Shows the thread state and its resolve and delete actions.
 *
 * @param props - Current state and thread actions.
 * @param props.resolved - Whether the thread is resolved.
 * @param props.onToggle - Toggles the resolved state.
 * @param props.onDelete - Deletes the thread.
 * @returns A compact header with labeled icon controls.
 */
function CommentHeader({ resolved, onToggle, onDelete }: CommentHeaderProps) {
  const toggleLabel = resolved ? "Reopen" : "Resolve";
  const ToggleIcon = resolved ? RotateCcw : Check;
  return (
    <header className="rivto-comment-actions">
      <strong>
        <MessageSquare size={14} aria-hidden="true" /> {resolved ? "Resolved" : "Comment"}
      </strong>
      <button type="button" aria-label={toggleLabel} title={toggleLabel} onClick={onToggle}>
        <ToggleIcon size={15} aria-hidden="true" />
      </button>
      <button type="button" aria-label="Delete thread" title="Delete thread" onClick={onDelete}>
        <Trash2 size={15} aria-hidden="true" />
      </button>
    </header>
  );
}

/* <NO-COMMIT>
 * Удаление привязки само по себе оставило бы карту с ответами. Стандартная
 * ветка удаляет этот ключ и вызывает привязанное к её ID удаление карточки в
 * общей группе истории.
 * </NO-COMMIT> */
/**
 * Removes a thread and its message namespace in one history operation.
 *
 * @param document - Document owning the messages and history.
 * @param messagesId - Thread-specific message namespace.
 * @param remove - Deletes the thread's side-block record.
 * @returns Deletes the thread and its messages.
 */
function deleteCommentThread(
  document: CommentThreadDeleter,
  messagesId: string,
  remove: () => boolean,
): void {
  /* <NO-COMMIT>
   * Удаляем целый раздел сообщений по ключу, затем вызываем удаление привязки.
   * Оба действия входят в историю одного документа, поэтому отмена может
   * вернуть и якорь, и переписку.
   * </NO-COMMIT> */
  document.history.batchUpdates(() => {
    document.pluginData.delete(messagesId);
    remove();
  });
}

/* <NO-COMMIT>
 * Объём удаления зависит от порядка показа. Список получает сообщения уже после
 * переноса корня в начало, поэтому может связать первое действие с удалением
 * целой ветки.
 * </NO-COMMIT> */
/** Inputs for one thread's ordered messages. */
interface CommentMessagesProps {
  /* <NO-COMMIT>
   * Строкам нужно изменение отдельных полей: редактор может заменить текст
   * ответа, а список — удалить ответ. Право удалить целую карту остаётся у
   * самой ветки.
   * </NO-COMMIT> */
  /** Document supplying message persistence and history. */
  readonly document: CommentMessageStorage;
  /* <NO-COMMIT>
   * Одинаковое устройство карт у всех веток позволяет использовать один
   * редактор. Конкретную карту ограничивает ключ, переданный вместе с записью.
   * </NO-COMMIT> */
  /** Thread-specific message namespace. */
  readonly messagesId: string;
  /* <NO-COMMIT>
   * Если сохранённый корень исчез или не прошёл проверку, первым станет самый
   * ранний из читаемых ответов. К нему тоже применяется действие удаления целой
   * ветки.
   * </NO-COMMIT> */
  /** Ordered messages, with the root first when it exists. */
  readonly messages: readonly CommentMessage[];
  /* <NO-COMMIT>
   * Закрытое обсуждение остаётся читаемым. Строке нужен статус, чтобы скрыть
   * кнопку входа в редактирование и оставить доступной кнопку удаления.
   * </NO-COMMIT> */
  /** Whether editing is disabled. */
  readonly resolved: boolean;
  /* <NO-COMMIT>
   * Это действие уже включает и карточку, и карту сообщений. При удалении корня
   * из списка результат должен быть тем же, что и при удалении обсуждения через
   * заголовок.
   * </NO-COMMIT> */
  /**
   * Removes the thread and all of its messages.
   *
   * @returns Completes the thread deletion.
   */
  readonly deleteThread: () => void;
}

/* <NO-COMMIT>
 * Позиция определяет смысл кнопки удаления, а ID — принадлежность локального
 * состояния. Если соседний ответ исчезнет, открытый редактор останется у своего
 * сообщения.
 * </NO-COMMIT> */
/**
 * Renders thread messages and applies root-versus-reply deletion behavior.
 *
 * @param props - Document, ordered messages, and thread deletion operation.
 * @param props.document - Document receiving reply deletion.
 * @param props.messagesId - Thread-specific namespace.
 * @param props.messages - Messages with the root first.
 * @param props.resolved - Whether message editing is disabled.
 * @param props.deleteThread - Deletes the root and entire thread.
 * @returns Message components with independent reply deletion.
 */
function CommentMessages({
  document,
  messagesId,
  messages,
  resolved,
  deleteThread,
}: CommentMessagesProps) {
  /* <NO-COMMIT>
   * Индекс берётся после сортировки и переноса корня в начало. Использовать для
   * определения корня порядок полей в карте нельзя: у реплик сообщения могли
   * появиться в разном порядке.
   * </NO-COMMIT> */
  return messages.map((message, index) => (
    <CommentMessageView
      key={message.id}
      message={message}
      document={document}
      messagesId={messagesId}
      resolved={resolved}
      /* <NO-COMMIT>
       * Решение принимается по позиции в видимом списке. Удаление первого
       * сообщения затрагивает и ответы; удаление любого следующего снимает
       * только его поле.
       * </NO-COMMIT> */
      onDelete={() => {
        if (index === 0) {
          deleteThread();
        } else {
          /* <NO-COMMIT>
           * Удаление ответа убирает только его поле и записывается в историю.
           * При отмене строка вновь займёт место по своему времени и ID.
           * </NO-COMMIT> */
          document.history.batchUpdates(() =>
            document.pluginData.deleteField(messagesId, message.id),
          );
        }
      }}
    />
  ));
}

/* <NO-COMMIT>
 * Найденный корень получает первое место независимо от времени публикации. Если
 * ID больше не найден, сохраняется прежний хронологический порядок целиком.
 * </NO-COMMIT> */
/**
 * Moves the identified root ahead of replies while preserving reply ordering.
 *
 * @param messages - Messages ordered by creation time and ID.
 * @param rootId - Persisted root identity, if one has been submitted.
 * @returns Root-first messages, or the supplied order when the root is missing.
 */
function orderCommentMessages(
  messages: readonly CommentMessage[],
  rootId?: string,
): readonly CommentMessage[] {
  /* <NO-COMMIT>
   * Корневой ID берётся из привязки, а не из даты. Поэтому часы автора более
   * раннего по времени ответа не превращают этот ответ в корень при показе.
   * </NO-COMMIT> */
  const root = messages.find((message) => message.id === rootId);
  /* <NO-COMMIT>
   * Сначала выводим найденное сообщение, затем все остальные в прежнем порядке.
   * Из списка ответов исключается именно его ID, даже если у двух сообщений
   * совпали время и текст.
   * </NO-COMMIT> */
  return root ? [root, ...messages.filter((message) => message.id !== rootId)] : messages;
}

/* <NO-COMMIT>
 * Документ оповещает обо всех правках. Сравнимый снимок одной карты даёт React
 * возможность пропустить перерисовку обсуждения при изменении другого блока.
 * </NO-COMMIT> */
/**
 * Subscribes to one thread's independently stored messages.
 *
 * @param document - Borrowed document containing the message namespace.
 * @param messagesId - Thread-specific plugin namespace.
 * @param threadId - Thread identity used to validate stored messages.
 * @returns Current detached messages in creation order.
 */
function useCommentMessages(
  document: CommentMessageReader,
  messagesId: string,
  threadId: string,
): CommentMessage[] {
  /* <NO-COMMIT>
   * Подписка привязана к документу: при его смене React снимет прежнего
   * слушателя. Пока открыт тот же документ, локальные и пришедшие извне
   * изменения используют одну точку входа.
   * </NO-COMMIT> */
  const subscribe = useCallback((listener: () => void) => document.subscribe(listener), [document]);
  const getSnapshot = useCallback(
    /* <NO-COMMIT>
     * Снимок пустого пространства данных сериализуется как объект. При
     * одинаковом содержимом повторное чтение даёт равную строку, хотя сам
     * объект документа мог быть прочитан заново.
     * </NO-COMMIT> */
    () => JSON.stringify(document.pluginData.get(messagesId) ?? {}),
    [document, messagesId],
  );
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  /* <NO-COMMIT>
   * Смена ID ветки требует заново проверить принадлежность сообщений даже при
   * равной строке снимка. Мемоизация учитывает оба входа разбора.
   * </NO-COMMIT> */
  return useMemo(() => readMessages(snapshot, threadId), [snapshot, threadId]);
}

/* <NO-COMMIT>
 * Строка сама управляет черновиком, но получает готовое действие удаления. Оно
 * может означать как удаление одного ответа, так и удаление всего обсуждения.
 * </NO-COMMIT> */
/** Props for a single editable comment message. */
interface CommentMessageViewProps {
  /* <NO-COMMIT>
   * Компоненту правки достаточно записать поле в историю. Он может сохранить
   * текст сообщения, но через этот контракт ему не передаётся операция удаления
   * всей ветки.
   * </NO-COMMIT> */
  /** Document borrowed for history and message mutations. */
  readonly document: CommentMessageWriter;
  /* <NO-COMMIT>
   * Ключ включает ID ветки и адресует карту. Сам ID сообщения выбирает поле
   * внутри неё: оба нужны, чтобы Save изменил именно открытую строку.
   * </NO-COMMIT> */
  /** Thread-specific message namespace. */
  readonly messagesId: string;
  /* <NO-COMMIT>
   * Из сохранённой записи берётся начальный текст, а при сохранении та же
   * запись даёт ID, время и подпись. Редактирование поэтому не меняет порядок
   * публикации.
   * </NO-COMMIT> */
  /** Current detached message. */
  readonly message: CommentMessage;
  /* <NO-COMMIT>
   * Статус запрещает начать новую правку через кнопку. Уже открытый редактор
   * определяется локальным состоянием строки, поэтому изменение статуса само по
   * себе его не закрывает.
   * </NO-COMMIT> */
  /** Resolved threads do not allow editing. */
  readonly resolved: boolean;
  /* <NO-COMMIT>
   * В строке нет полного списка и корневого ID. Решение о том, какую часть
   * обсуждения удалит кнопка, уже принял родитель при обходе сообщений.
   * </NO-COMMIT> */
  /**
   * Removes the message, or the thread when it is the first message.
   *
   * @returns Completes the corresponding document mutation.
   */
  readonly onDelete: () => void;
}

/* <NO-COMMIT>
 * Локальный режим правки принадлежит строке с ID сообщения. Другие ответы
 * остаются в режиме чтения, пока пользователь редактирует свой черновик.
 * </NO-COMMIT> */
/**
 * Displays and edits one independently collaborative message.
 *
 * @param props - Message, resolution state, and document mutation context.
 * @param props.document - Document owning the message.
 * @param props.messagesId - Thread-specific message namespace.
 * @param props.message - Current detached message.
 * @param props.resolved - Whether editing is disabled.
 * @param props.onDelete - Removes the message or its thread.
 * @returns Message content with edit and delete controls.
 */
function CommentMessageView({
  document,
  messagesId,
  message,
  resolved,
  onDelete,
}: CommentMessageViewProps) {
  const [editing, setEditing] = useState(false);
  return (
    <div className="rivto-comment-message" data-comment-message-id={message.id}>
      {message.author && <strong>{message.author.name}</strong>}
      {editing ? (
        <CommentMessageEditor
          document={document}
          messagesId={messagesId}
          message={message}
          /* <NO-COMMIT>
           * После закрытия формы текст снова читается из сообщения документа.
           * Поэтому Cancel вернёт исходный текст, а Save покажет текст, который
           * прошёл запись.
           * </NO-COMMIT> */
          onClose={() => setEditing(false)}
        />
      ) : (
        <>
          <p>{message.content}</p>
          <div className="rivto-comment-message-actions">
            {/* <NO-COMMIT>
             * Закрытие ветки скрывает кнопку Edit у читаемого сообщения.
             * Удаление доступно и после закрытия, с тем же различием между
             * корнем и ответом.
             * </NO-COMMIT> */}
            {!resolved && (
              /* <NO-COMMIT>
               * Открытие формы ещё не меняет текст и не добавляет шаг в
               * историю. До сохранения пользователь может вернуться к чтению,
               * сохранив прежнее сообщение.
               * </NO-COMMIT> */
              <button type="button" aria-label="Edit" title="Edit" onClick={() => setEditing(true)}>
                <Pencil size={14} aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              aria-label="Delete message"
              title="Delete message"
              onClick={onDelete}
            >
              <Trash2 size={14} aria-hidden="true" />
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/* <NO-COMMIT>
 * Для правки передаются адрес карты и конкретная запись из неё. Одна форма
 * меняет текст только этого сообщения, даже если рядом появится новый ответ.
 * </NO-COMMIT> */
/** Inputs for editing an existing message. */
interface CommentMessageEditorProps {
  /* <NO-COMMIT>
   * Окончательный текст попадает в группу истории только при Save. Ввод в поле
   * до этого не вызывает обновления сохранённого сообщения.
   * </NO-COMMIT> */
  /** Document receiving the edit. */
  readonly document: CommentMessageWriter;
  /* <NO-COMMIT>
   * Поле с ID сообщения записывается в карту открытого обсуждения. Так
   * повторное сохранение заменяет запись, а не публикует новый ответ в списке.
   * </NO-COMMIT> */
  /** Thread-specific message namespace. */
  readonly messagesId: string;
  /* <NO-COMMIT>
   * Запись служит исходным значением черновика и основой для сохранения.
   * Меняется только content; ID, подпись и время публикации переносятся в
   * обновлённое поле.
   * </NO-COMMIT> */
  /** Message whose content is being edited. */
  readonly message: CommentMessage;
  /* <NO-COMMIT>
   * Один вызов закрывает форму и при успешной записи, и при отмене. Отличие
   * этих действий определяется тем, была ли до закрытия запись в документ.
   * </NO-COMMIT> */
  /**
   * Closes this editor after save or cancellation.
   *
   * @returns Restores the message display.
   */
  readonly onClose: () => void;
}

/* <NO-COMMIT>
 * Текст копируется в черновик при открытии редактора. Каждый следующий ввод
 * меняет состояние формы, поэтому Cancel может закрыть её без нового действия в
 * истории.
 * </NO-COMMIT> */
/**
 * Edits one message and saves its replacement text through document history.
 *
 * @param props - Message, document, and editor-close callback.
 * @param props.document - Document receiving the edit.
 * @param props.messagesId - Thread-specific message namespace.
 * @param props.message - Detached message being edited.
 * @param props.onClose - Closes the editor after save or cancellation.
 * @returns A text editor with save and cancel controls.
 */
function CommentMessageEditor({
  document,
  messagesId,
  message,
  onClose,
}: CommentMessageEditorProps) {
  const [draft, setDraft] = useState(message.content);
  /* <NO-COMMIT>
   * Save записывает текст без краевых пробелов по прежнему ID и закрывает
   * форму. Кнопка недоступна, если после удаления пробелов ничего не осталось.
   * </NO-COMMIT> */
  /**
   * Saves the replacement text and closes the editor.
   *
   * @returns Replaces the message's content through document history.
   */
  function save() {
    /* <NO-COMMIT>
     * Обновлённое поле наследует данные из сообщения, меняется только его
     * текст. Сохранение не пересчитывает время и не переносит отредактированный
     * ответ в конец обсуждения.
     * </NO-COMMIT> */
    document.history.batchUpdates(() =>
      document.pluginData.setField(messagesId, message.id, { ...message, content: draft.trim() }),
    );
    onClose();
  }
  return (
    <>
      <textarea
        aria-label="Edit comment"
        value={draft}
        /* <NO-COMMIT>
         * Значение textarea принадлежит открытому редактору. Cancel просто
         * закрывает его, поэтому набранный текст не требует обратной записи или
         * Undo.
         * </NO-COMMIT> */
        onChange={(event) => setDraft(event.target.value)}
      />
      <button type="button" disabled={!draft.trim()} onClick={save}>
        Save
      </button>
      <button type="button" onClick={onClose}>
        Cancel
      </button>
    </>
  );
}

/* <NO-COMMIT>
 * Форме передаются отдельно адрес хранения и действие назначения корня. Это
 * позволяет опубликовать первое сообщение тем же способом, что и дальнейшие
 * ответы.
 * </NO-COMMIT> */
/** Props for the new-message composer. */
interface CommentComposerProps extends Pick<CommentsOptions, "author"> {
  /* <NO-COMMIT>
   * Публикация добавляет в карту одно поле и при необходимости вызывает
   * установку корневого ID. Считывать и сохранять целиком предыдущий список
   * форме не требуется.
   * </NO-COMMIT> */
  /** Document receiving the message. */
  readonly document: CommentMessageWriter;
  /* <NO-COMMIT>
   * Даже у ещё пустого обсуждения есть ключ карты сообщений. По этому адресу
   * новый ответ сможет дополнить карту, которую уже получила другая реплика.
   * </NO-COMMIT> */
  /** Thread-specific message namespace. */
  readonly messagesId: string;
  /* <NO-COMMIT>
   * Сохранённая запись несёт ID ветки помимо своего ключа. При чтении можно
   * обнаружить ошибочно оказавшееся здесь сообщение и пропустить его отдельно.
   * </NO-COMMIT> */
  /** Side-block identity of the thread. */
  readonly threadId: string;
  /* <NO-COMMIT>
   * От наличия прочитанных сообщений зависят и подпись формы, и закрепление
   * корня. Одного служебного поля created для перехода в режим ответа
   * недостаточно.
   * </NO-COMMIT> */
  /** Whether the form creates a reply rather than the first message. */
  readonly hasMessages: boolean;
  /* <NO-COMMIT>
   * Форма передаёт родителю уже выданный ID первого сообщения. Родитель
   * записывает его в привязку, пока ещё открыта группа истории публикации.
   * </NO-COMMIT> */
  /**
   * Records the first message as the root of this thread.
   *
   * @param id - Identity of the message being created.
   * @returns Updates the thread's root identity.
   */
  readonly onFirstMessage: (id: string) => void;
}

/* <NO-COMMIT>
 * Первый текст и ответ используют одну форму, но у них разные подписи поля и
 * кнопки. Выбор зависит от наличия прочитанных сообщений, а черновик остаётся в
 * состоянии формы.
 * </NO-COMMIT> */
/**
 * Creates a new independent message for a thread.
 *
 * @param props - Document, thread identity, and optional author.
 * @param props.document - Document receiving the message.
 * @param props.messagesId - Thread-specific message namespace.
 * @param props.threadId - Side-block identity of the thread.
 * @param props.hasMessages - Whether the form labels the message as a reply.
 * @param props.onFirstMessage - Records the first message identity.
 * @param props.author - Optional author copied onto the new message.
 * @returns A text composer that clears after a successful submission.
 */
function CommentComposer(props: CommentComposerProps) {
  const { hasMessages } = props;
  const [text, setText] = useState("");
  return (
    <form
      /* <NO-COMMIT>
       * Отправка остаётся внутри формы обсуждения. Поле очищается только после
       * записи непустого сообщения, поэтому одно нажатие с пробелами не создаст
       * пустого ответа.
       * </NO-COMMIT> */
      onSubmit={(event) => {
        event.preventDefault();
        if (createCommentMessage(props, text)) {
          setText("");
        }
      }}
    >
      <textarea
        aria-label={hasMessages ? "Reply to comment" : "New comment"}
        placeholder={hasMessages ? "Write a reply..." : "Write a comment..."}
        value={text}
        /* <NO-COMMIT>
         * Ввод нескольких символов меняет только черновик. Другие представления
         * документа получат новый ответ после отправки, сразу с готовым
         * текстом.
         * </NO-COMMIT> */
        onChange={(event) => setText(event.target.value)}
      />
      <button type="submit" disabled={!text.trim()}>
        {hasMessages ? "Reply" : "Comment"}
      </button>
    </form>
  );
}

/* <NO-COMMIT>
 * UUID выдаётся только после проверки текста. У ввода из одних пробелов не
 * будет ни собственной записи, ни изменения корня ветки.
 * </NO-COMMIT> */
/**
 * Stores nonempty text in a new collaborative message field.
 *
 * @param props - Thread persistence, first-message callback, and optional author.
 * @param text - Untrimmed composer content.
 * @returns Whether a nonempty message was created.
 */
function createCommentMessage(props: CommentComposerProps, text: string): boolean {
  const content = text.trim();
  if (!content) {
    return false;
  }
  const { document, messagesId, threadId, author, hasMessages, onFirstMessage } = props;
  /* <NO-COMMIT>
   * У двух ответов, созданных в одну миллисекунду, будут самостоятельные ключи.
   * Для слияния этих полей репликам нужна карта, созданная вместе с веткой.
   * </NO-COMMIT> */
  const message: CommentMessage = {
    id: crypto.randomUUID(),
    threadId,
    content,
    createdAt: Date.now(),
    ...(author ? { author } : {}),
  };
  /* <NO-COMMIT>
   * Первый текст и ID корня записываются одним действием истории. Последующие
   * ответы добавляют только своё поле и сохраняют существующий выбор корня.
   * </NO-COMMIT> */
  document.history.batchUpdates(() => {
    document.pluginData.setField(messagesId, message.id, message);
    if (!hasMessages) {
      onFirstMessage(message.id);
    }
  });
  return true;
}

/* <NO-COMMIT>
 * При чтении проверяются значения каждого поля карты, затем сообщения
 * сортируются по времени и ID. Служебное поле создания и записи чужой ветки не
 * должны стать строками обсуждения.
 * </NO-COMMIT> */
/**
 * Reads structurally valid messages for a thread from a serialized snapshot.
 *
 * @param snapshot - Serialized detached message namespace.
 * @param threadId - Side-block identity to select.
 * @returns Messages ordered by creation time and stable ID.
 */
function readMessages(snapshot: string, threadId: string): CommentMessage[] {
  const records: unknown = JSON.parse(snapshot);
  if (!records || typeof records !== "object" || Array.isArray(records)) {
    return [];
  }
  return Object.values(records)
    /* <NO-COMMIT>
     * Ошибка в одном поле исключает только его значение. Например, служебный
     * флаг true может находиться рядом с двумя полноценными ответами после
     * слияния реплик.
     * </NO-COMMIT> */
    .flatMap((value) => {
      if (!value || typeof value !== "object" || Array.isArray(value)) {
        return [];
      }
      const message = value as Record<string, unknown>;
      if (
        typeof message.id !== "string" ||
        message.threadId !== threadId ||
        typeof message.content !== "string" ||
        typeof message.createdAt !== "number"
      ) {
        return [];
      }
      /* <NO-COMMIT>
       * Сообщение без автора допустимо. Если автор указан, но у него нет
       * строковых ID и имени, пропускается эта запись целиком, а остальные
       * ответы остаются читаемыми.
       * </NO-COMMIT> */
      let author: CommentAuthor | undefined;
      if (message.author !== undefined) {
        const value = message.author;
        if (
          !value ||
          typeof value !== "object" ||
          !("id" in value) ||
          typeof value.id !== "string" ||
          !("name" in value) ||
          typeof value.name !== "string"
        ) {
          return [];
        }
        author = { id: value.id, name: value.name };
      }
      return [
        {
          id: message.id,
          threadId,
          content: message.content,
          createdAt: message.createdAt,
          ...(author ? { author } : {}),
        },
      ];
    })
    /* <NO-COMMIT>
     * Если часы двух авторов дали одно время, ID определяют порядок независимо
     * от того, в каком порядке поля появились в карте. Отдельно выбранный
     * корень затем выводится первым.
     * </NO-COMMIT> */
    .sort((left, right) => left.createdAt - right.createdAt || left.id.localeCompare(right.id));
}

/* <NO-COMMIT>
 * Только логическое true закрывает ветку. Отсутствующий или нестроковый ID
 * корня оставляет сообщения в порядке по времени и ID.
 * </NO-COMMIT> */
/**
 * Reads supported thread state without trusting plugin data.
 *
 * @param block - Current detached side-block record.
 * @returns Resolution and optional root identity, defaulting to an open thread.
 */
function readThreadData(block: SideBlock): CommentThreadData {
  if (!block.data || typeof block.data !== "object") {
    return { resolved: false };
  }
  const data = block.data as Record<string, unknown>;
  return {
    resolved: data.resolved === true,
    ...(typeof data.rootMessageId === "string" ? { rootMessageId: data.rootMessageId } : {}),
  };
}
