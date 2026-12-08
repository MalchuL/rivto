/* <NO-COMMIT>
 * У примера два типа данных. Привязка хранит якорь и ID контейнера. Обычные
 * блоки этого документа хранят текст и оформление. Поэтому перенос строки и
 * редактирование заметки используют одну историю.
 * </NO-COMMIT> */
import {
  COMMENT_SIDE_BLOCK_TYPE,
  commentsExtension,
  createCommentSideBlockRenderer,
  createCommentThread,
  createEditableSideBlock,
  getSideBlockPage,
  ContainerBlockBehavior,
  editorControlProps,
  PageAddBlockButton,
  SideBlockEditor,
  SideBlockContent,
  SideLayoutConnectorModeContext,
  SideLayoutRegistry,
  sideLayoutExtension,
  useReactPanel,
  useBlockSelectionAnchor,
  type ReactEditorExtension,
  type ReactEditorApi,
  type SideBlockRendererProps,
  type SideBlockPage,
  type SideLayoutConnectorMode,
} from "@chulane/rivto-react";
import { BlockColorPalette, BLOCK_BACKGROUND_COLORS } from "./block-color-palette";
import type { BlockInput, BlockNode, DocumentModel } from "@chulane/document-model";
import { Trash2, Settings2 } from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "../../../packages/react-rivto-editor/src/components/ui/popover";
import { Button } from "../../../packages/react-rivto-editor/src/components/ui/button";
import { z } from "zod";

/* <NO-COMMIT>
 * Из записи нужен непустой rootBlockId. Строка проходит только первую проверку:
 * существование блока, его тип и положение в хранилище проверяет представление.
 * </NO-COMMIT> */
/** Document subtree identity associated with one demo note. */
const sideNoteDataSchema = z.object({ rootBlockId: z.string().min(1) });
/* <NO-COMMIT>
 * Даже у обычного блока может быть свойство fill. При открытии заметки
 * проверяют специальный тип её контейнера, чтобы чужой блок не стал корнем
 * вложенной панели.
 * </NO-COMMIT> */
const SIDE_NOTE_CONTAINER_TYPE = "demo.side-note-container";
/* <NO-COMMIT>
 * Заливка и контур выбираются независимо. Для каждого поля default берёт свой
 * цвет темы, а transparent явно скрывает заливку или линию даже при
 * непрозрачной теме.
 * </NO-COMMIT> */
/** Theme palette shared by the note's fill and border selectors. */
const COLORS = ["default", "transparent", ...BLOCK_BACKGROUND_COLORS.slice(1)] as const;
/* <NO-COMMIT>
 * Схема применяется к свойствам блока при его регистрации и чтении. Поэтому
 * заметка без явного оформления сразу выглядит как карточка, а неизвестное
 * значение делает данные непригодными для показа.
 * </NO-COMMIT> */
const appearanceSchema = z.object({
  /* <NO-COMMIT>
   * При пропущенной заливке используется фон темы. Выбранная прозрачность
   * остаётся отдельным токеном и после сохранения документа.
   * </NO-COMMIT> */
  fill: z.enum(COLORS).default("default"),
  /* <NO-COMMIT>
   * Без собственного цвета рамка использует цвет границ темы. Этот выбор не
   * зависит от того, какого цвета фон заметки.
   * </NO-COMMIT> */
  borderColor: z.enum(COLORS).default("default"),
  /* <NO-COMMIT>
   * По умолчанию достаточно обычной CSS-рамки. Для dashed в режиме карточки
   * вместо неё монтируется SVG, у которого можно двигать штрихи.
   * </NO-COMMIT> */
  borderStyle: z.enum(["solid", "dashed"]).default("solid"),
  /* <NO-COMMIT>
   * По умолчанию пунктир неподвижен. Сохранённый флаг действует только при
   * наличии контура из штрихов и с учётом системной настройки движения.
   * </NO-COMMIT> */
  animated: z.boolean().default(false),
  /* <NO-COMMIT>
   * У новой заметки есть фон и рамка. Режим editor скрывает оформление, но
   * выбранные цвета остаются в свойствах и возвращаются при выборе card.
   * </NO-COMMIT> */
  appearance: z.enum(["card", "editor"]).default("card"),
});
/* <NO-COMMIT>
 * Тип описывает результат чтения через схему. Для полей с умолчаниями компонент
 * получает уже определённое значение, даже если у блока его ещё нет.
 * </NO-COMMIT> */
type SideNoteAppearance = z.infer<typeof appearanceSchema>;
/* <NO-COMMIT>
 * Строка, пришедшая из select, должна обозначать один из четырёх вариантов.
 * Произвольное значение не передаётся в контекст раскладки.
 * </NO-COMMIT> */
const sideBlockConnectorModeSchema = z.enum(["all", "none", "first", "center"]);
/* <NO-COMMIT>
 * До ручного выбора демо соединяет якорь с первой карточкой группы. Когда она
 * исчезнет, линия может перейти к следующей видимой карточке.
 * </NO-COMMIT> */
const DEFAULT_DEMO_SIDE_BLOCK_CONNECTOR_MODE: SideLayoutConnectorMode = "first";

/* <NO-COMMIT>
 * Запись доступна только внутри обёртки демо. Панель инструментов без этой
 * обёртки не сможет изменить настройку и скрывает селектор.
 * </NO-COMMIT> */
/** Shares the host setter with the demo's toolbar occurrences. */
const DemoSideLayoutConnectorModeSetterContext = createContext<
  ((mode: SideLayoutConnectorMode) => void) | null
>(null);

/* <NO-COMMIT>
 * Исходное значение undefined оставляет в силе настройки расширения. После
 * выбора меняется контекст React. Документ, панель и история Undo сохраняются.
 * </NO-COMMIT> */
/**
 * Owns the demo's session-only side-block connector override.
 *
 * The extension configuration remains effective until the user selects a mode.
 * Updates flow through the public presentation provider without replacing editors.
 *
 * @param props - Existing demo application content.
 * @param props.children - Demo routes and editor panels rendered unchanged.
 * @returns The demo subtree with host state available to controls and side layouts.
 */
export function DemoSideLayoutConnectorModeProvider({
  children,
}: {
  /* <NO-COMMIT>
   * Дочерние панели под одним провайдером сразу видят одинаковый выбор. Другая
   * вкладка браузера при открытии получает собственное начальное состояние.
   * </NO-COMMIT> */
  readonly children: ReactNode;
}) {
  const [override, setOverride] = useState<SideLayoutConnectorMode>();
  return (
    <DemoSideLayoutConnectorModeSetterContext.Provider value={setOverride}>
      <SideLayoutConnectorModeContext.Provider value={override}>
        {children}
      </SideLayoutConnectorModeContext.Provider>
    </DemoSideLayoutConnectorModeSetterContext.Provider>
  );
}

/* <NO-COMMIT>
 * Селектор доступен там, где есть функция изменения режима. До первого выбора
 * он показывает first, совпадающий с исходной настройкой демо.
 * </NO-COMMIT> */
/**
 * Displays the demo's compact native connector-mode setting.
 *
 * @returns A labeled select bound to the host override, or null outside its provider.
 */
export function DemoSideLayoutConnectorModeControl() {
  const mode = useContext(SideLayoutConnectorModeContext);
  const setMode = useContext(DemoSideLayoutConnectorModeSetterContext);
  if (!setMode) {
    return null;
  }
  return (
    <label className="demo-block-id-toggle">
      Side block wires
      <select
        value={mode ?? DEFAULT_DEMO_SIDE_BLOCK_CONNECTOR_MODE}
        /* <NO-COMMIT>
         * Перед записью проверяем значение option. Меняется только режим линий
         * в текущем приложении, без команды редактора или записи в документ.
         * </NO-COMMIT> */
        onChange={(event) => setMode(sideBlockConnectorModeSchema.parse(event.target.value))}
      >
        <option value="first">First block</option>
        <option value="all">All blocks</option>
        <option value="center">Center of blocks</option>
        <option value="none">None</option>
      </select>
    </label>
  );
}

/* <NO-COMMIT>
 * Эти переменные устанавливаются на оболочке отдельной заметки. Её сосед по
 * тому же якорю может иметь другую заливку и рамку.
 * </NO-COMMIT> */
/** CSS variables consumed by the note container. */
interface SideNoteStyle extends CSSProperties {
  /* <NO-COMMIT>
   * Разрешённый цвет применяется к фону оболочки. У дочернего блока с
   * собственным фоном остаётся свой цвет над заливкой заметки.
   * </NO-COMMIT> */
  readonly "--side-note-fill": string;
  /* <NO-COMMIT>
   * Сплошную линию рисует рамка оболочки, пунктирную — прямоугольник SVG. Оба
   * читают один цвет, поэтому выбор в палитре сохраняется при смене стиля.
   * </NO-COMMIT> */
  readonly "--side-note-border": string;
}

/* <NO-COMMIT>
 * Для default вызывающий код задаёт свою переменную темы — фон или границу.
 * Именованный цвет тоже остаётся ссылкой на тему, а transparent даёт
 * прозрачность без такой ссылки.
 * </NO-COMMIT> */
/**
 * Resolves a selected theme color without conflating default and transparent.
 *
 * @param value - Persisted palette choice.
 * @param fallback - Theme color used by the default choice.
 * @returns A CSS color or theme variable reference.
 */
function resolveSideNoteColor(value: SideNoteAppearance["fill"], fallback: string): string {
  if (value === "default") {
    return fallback;
  }
  return value === "transparent" ? "transparent" : `var(--rivto-block-${value})`;
}

/* <NO-COMMIT>
 * Контейнер наследует обработку Enter для пустого блока: создаётся первый
 * пишущий ребёнок, к нему переходят выделение и каретка. У непустого блока эта
 * ветка не срабатывает.
 * </NO-COMMIT> */
/** Applies shared container behavior to the document root of a side note. */
class SideNoteContainerBehavior extends ContainerBlockBehavior {
  /* <NO-COMMIT>
   * Поведение выбирается по типу блока. Абзац в этой же заметке сохраняет
   * обычный Enter для текста, даже если у него тоже нет детей.
   * </NO-COMMIT> */
  /**
   * Selects the registered side-note container for shared container behavior.
   *
   * @param context - Block being evaluated by the behavior registry.
   * @returns Whether this block is a side-note container.
   */
  isAvailable(context: BlockInput): boolean {
    return context.type === SIDE_NOTE_CONTAINER_TYPE;
  }
}

/* <NO-COMMIT>
 * Обычно панель показывает детей скрытого контейнера, а не его собственную
 * строку. Этот рендерер нужен для случая прямого показа блока.
 * </NO-COMMIT> */
/* <NO-COMMIT>
 * Якорь связывает DOM-узел с ID самого контейнера. Выделение его подписи тогда
 * относится к контейнеру, а не к первому редактируемому ребёнку.
 * </NO-COMMIT> */
/**
 * Provides selectable content when a side-note container is displayed directly.
 *
 * Normal side-note panels display the container's children instead of the root.
 *
 * @param props - Identity of the container being rendered.
 * @param props.blockId - Persisted container block ID.
 * @returns A selection anchor for the container's content region.
 */
function SideNoteContainer({ blockId }: { readonly blockId: string }) {
  const anchor = useBlockSelectionAnchor(blockId);
  return <div {...anchor}>Side note</div>;
}

/* <NO-COMMIT>
 * Запись без непустого ID показывает сообщение об ошибке. Это важно до
 * монтирования редактора: отсутствие корня не должно случайно открыть весь
 * документ.
 * </NO-COMMIT> */
/**
 * Displays the document-owned children associated with a side note.
 *
 * @param props - Side record and its removal callback.
 * @param props.block - Persisted note association.
 * @param props.remove - Removes the note association.
 * @returns A scoped editor and note controls, or an error for invalid data.
 */
function SideNote({ block, remove }: SideBlockRendererProps) {
  const parsed = sideNoteDataSchema.safeParse(block.data);
  if (!parsed.success) {
    return <div role="alert">Invalid side note data</div>;
  }
  return <SideNoteView rootBlockId={parsed.data.rootBlockId} remove={remove} />;
}

/* <NO-COMMIT>
 * Контейнер должен быть непосредственным ребёнком storageRootId. Даже блок
 * правильного типа с тем же ID после переноса на страницу теряет право
 * представлять эту заметку.
 * </NO-COMMIT> */
/**
 * Resolves a renderer reference only while side storage still owns its note.
 *
 * @param document - Document containing topology and the referenced block.
 * @param rootBlockId - Candidate note-container identity from side-block data.
 * @returns The stable note node, or undefined outside the demo side storage.
 */
function getStoredSideNoteContainer(
  document: Parameters<typeof getSideBlockPage>[0],
  rootBlockId: string,
): BlockNode | undefined {
  const topology = getSideBlockPage(document);
  const block = document.blocks.getBlockNode(rootBlockId);
  return topology &&
    document.blocks.getParentId(rootBlockId) === topology.storageRootId &&
    block?.type === SIDE_NOTE_CONTAINER_TYPE
    ? block
    : undefined;
}

/* <NO-COMMIT>
 * После разбора записи представлению остаются адрес контейнера и удаление
 * привязки. Оформление оно читает отдельно из действующих свойств блока.
 * </NO-COMMIT> */
/** Properties for a note bound to its persisted document container. */
interface SideNoteViewProps {
  /* <NO-COMMIT>
   * Это ID контейнера, отличный от ID привязки и блока-якоря. По нему панель
   * получает детей, а меню — сохранённые свойства оформления.
   * </NO-COMMIT> */
  /** Document-owned root containing the editable blocks. */
  readonly rootBlockId: string;
  /* <NO-COMMIT>
   * Переданный callback удаляет запись о привязке. Владелец содержимого
   * отдельно удаляет дерево, объединяя обе операции одной группой истории.
   * </NO-COMMIT> */
  /** Removes the containing note. */
  readonly remove: SideBlockRendererProps["remove"];
}

/* <NO-COMMIT>
 * Оболочка и её кнопки принадлежат конкретной заметке. Детей контейнера
 * показывает вложенная Page. Поэтому у абзаца сохраняются интервалы между
 * строками, у счётчика — кнопка, а у Bento — промежутки между плитками.
 * </NO-COMMIT> */
/**
 * Displays a side note and its independently persisted appearance.
 *
 * @param props - Container identity and note removal callback.
 * @param props.rootBlockId - Document-owned root containing the note's blocks.
 * @param props.remove - Removes the note association.
 * @returns The styled note and its scoped editing panel.
 */
function SideNoteView({ rootBlockId, remove }: SideNoteViewProps) {
  const panel = useReactPanel();
  const appearance = useSideNoteAppearance(rootBlockId);
  if (!appearance) {
    return <div role="alert">Invalid side note data</div>;
  }
  const style: SideNoteStyle = {
    "--side-note-fill": resolveSideNoteColor(appearance.fill, "var(--rivto-background)"),
    "--side-note-border": resolveSideNoteColor(appearance.borderColor, "var(--rivto-border)"),
  };
  return (
    <SideBlockEditor rootBlockId={rootBlockId}>
      <div
        className="demo-side-note"
        data-side-note
        data-appearance={appearance.appearance}
        data-border-style={appearance.borderStyle}
        data-border-animated={appearance.animated}
        style={style}
      >
        {/* <NO-COMMIT>
         * При dashed сплошная рамка прозрачна, а штрихи рисует SVG.
         * Переключение в editor убирает SVG целиком, не стирая выбранные стиль
         * и цвет.
         * </NO-COMMIT> */}
        {appearance.appearance === "card" && appearance.borderStyle === "dashed" && (
          <svg className="demo-side-note-border" aria-hidden="true">
            <rect x="1" y="1" width="calc(100% - 2px)" height="calc(100% - 2px)" rx="13" />
          </svg>
        )}
        <div className="demo-side-note-controls">
          <Popover>
            <PopoverTrigger asChild>
              <Button
                {...editorControlProps}
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label="Side note settings"
                title="Side note settings"
              >
                <Settings2 size={14} aria-hidden="true" />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" role="dialog" aria-label="Side note settings">
              <SideNoteSettings rootBlockId={rootBlockId} appearance={appearance} />
            </PopoverContent>
          </Popover>
          <Button
            {...editorControlProps}
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="Delete note"
            title="Delete note"
            /* <NO-COMMIT>
             * Пока меню открыто, контейнер может сменить родителя. Проверка при
             * нажатии исключает удаление блока, который уже оказался в
             * авторском дереве.
             * </NO-COMMIT> */
            onClick={() => {
              if (!getStoredSideNoteContainer(panel.editor.getDocument(), rootBlockId)) {
                return;
              }
              /* <NO-COMMIT>
               * Одно Undo должно вернуть одновременно привязку, дочерние блоки
               * и сохранённое оформление. Поэтому удаление контейнера и записи
               * входит в одну группу.
               * </NO-COMMIT> */
              panel.batchUpdates(() => {
                panel.editor.blocks.removeBlock(rootBlockId);
                return remove();
              });
              /* <NO-COMMIT>
               * Вместе с заметкой исчезает и кнопка удаления. Возвращаем фокус
               * внешней панели без прокрутки, чтобы Undo с клавиатуры снова
               * попал в редактор.
               * </NO-COMMIT> */
              panel.getRoot()?.focus({ preventScroll: true });
            }}
          >
            <Trash2 size={14} aria-hidden="true" />
          </Button>
        </div>
        {/* <NO-COMMIT>
         * Пустое состояние передано самой Page. После удаления последнего
         * ребёнка та же область принимает файл или создаёт пишущий блок по
         * Enter. Undo вставки снова показывает кнопку.
         * </NO-COMMIT> */}
        <SideBlockContent emptyContent={<SideNoteActions />} />
      </div>
    </SideBlockEditor>
  );
}

/* <NO-COMMIT>
 * Основная Page не видит блоков хранилища. Подписка на общий документ позволяет
 * заметке получить новые стили и закрыть редактирование, если её контейнер
 * переместили.
 * </NO-COMMIT> */
/**
 * Subscribes to note appearance through the owning editor rather than the outer page panel.
 *
 * The outer panel intentionally excludes storage blocks. Every snapshot revalidates
 * the storage parent before exposing properties, so moved or replaced references
 * unmount their controls instead of mutating another page subtree.
 *
 * @param rootBlockId - Candidate note container already validated by its renderer.
 * @returns Current validated appearance, or undefined when the reference becomes stale.
 */
function useSideNoteAppearance(rootBlockId: string): SideNoteAppearance | undefined {
  const panel = useReactPanel();
  const document = panel.editor.getDocument();
  const subscribe = useCallback(
    /* <NO-COMMIT>
     * Изменение цвета затрагивает сам узел, а перенос может поменять только
     * родителя. Подписываемся на оба события, чтобы прежняя ссылка не осталась
     * доступной после переноса.
     * </NO-COMMIT> */
    (listener: () => void) => {
      const releaseNode = document.blocks.subscribeBlockNode(rootBlockId, listener);
      const releaseStructure = document.blocks.subscribeStructure(listener);
      /* <NO-COMMIT>
       * При смене ID или документа React снимает обе подписки. Изменения старой
       * заметки больше не вызывают перечитывание новой.
       * </NO-COMMIT> */
      return () => {
        releaseStructure();
        releaseNode();
      };
    },
    [document, rootBlockId],
  );
  const getSnapshot = useCallback(
    /* <NO-COMMIT>
     * Возвращаем узел только после проверки родителя и типа. Для несвязанного
     * изменения тот же экземпляр узла остаётся тем же снимком для React.
     * </NO-COMMIT> */
    () => getStoredSideNoteContainer(document, rootBlockId),
    [document, rootBlockId],
  );
  const block = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  /* <NO-COMMIT>
   * Отсутствующее свойство можно заполнить умолчанием, отсутствующий контейнер
   * — нельзя. Некорректное значение в props тоже оставляет представление без
   * редактируемой карточки.
   * </NO-COMMIT> */
  return useMemo(() => {
    const parsed = appearanceSchema.safeParse(block?.props ?? {});
    return block && parsed.success ? parsed.data : undefined;
  }, [block]);
}

/* <NO-COMMIT>
 * Кнопка живёт внутри панели пустой заметки. Брошенный PNG становится ребёнком
 * её контейнера. Отмена возвращает пустую область, в которой Enter снова
 * создаёт первый блок.
 * </NO-COMMIT> */
/**
 * Adds a writing block from the side note's empty-state control.
 *
 * The Page surface mounts the control only while this panel has no visible roots.
 *
 * @returns An add control for the current note, or null if its container is unavailable.
 */
function SideNoteActions() {
  const panel = useReactPanel();
  const rootBlockId = panel.rootBlockId;
  /* <NO-COMMIT>
   * Проверка выполняется и при показе, и при активации. Если удалённый участник
   * перенёс корень между ними, кнопка не вставит блок в его новое расположение.
   * </NO-COMMIT> */
  /**
   * Checks the persisted container both when rendering and when the add control is activated.
   *
   * @returns Whether this panel still displays a note belonging to demo side storage.
   */
  const canInsert = () =>
    Boolean(rootBlockId && getStoredSideNoteContainer(panel.editor.getDocument(), rootBlockId));
  if (!canInsert()) {
    return null;
  }
  return <PageAddBlockButton dropZone canInsert={canInsert} />;
}

/* <NO-COMMIT>
 * Меню открыто в контексте панели, но редактируемые поля принадлежат её
 * скрытому контейнеру. Поэтому передаём конкретный ID и прочитанные для него
 * значения.
 * </NO-COMMIT> */
/** Props for settings bound to the document-owned container. */
interface SideNoteSettingsProps {
  /* <NO-COMMIT>
   * При открытом меню фокус может перейти с текста на кнопку палитры. Адрес
   * записи от этого не меняется: используется ID контейнера этой заметки.
   * </NO-COMMIT> */
  /** Stable container identity. */
  readonly rootBlockId: string;
  /* <NO-COMMIT>
   * Значения приходят из подписки на узел документа. После отмены или смены
   * вида отмеченный образец соответствует сохранённому цвету.
   * </NO-COMMIT> */
  /** Current validated appearance settings. */
  readonly appearance: SideNoteAppearance;
}

/* <NO-COMMIT>
 * Меню меняет свойства контейнера, общие для его представлений. Переключение
 * вида оставляет детей и их текст на месте. Выбор цветов доступен и после
 * загрузки снимка.
 * </NO-COMMIT> */
/**
 * Updates the side note's appearance through the document block manager.
 *
 * @param props - Current container identity and appearance.
 * @param props.rootBlockId - Document block receiving changes.
 * @param props.appearance - Current appearance used by the controls.
 * @returns Accessible appearance controls with immediate persisted updates.
 */
function SideNoteSettings({ rootBlockId, appearance }: SideNoteSettingsProps) {
  const panel = useReactPanel();
  // The scoped panel protects its hidden root; its owner edits container settings.
  /* <NO-COMMIT>
   * Команда получает только изменяемые поля. Запись через владельца документа
   * разрешена после проверки хранилища. Устаревший ID при открытом меню
   * вызывает ошибку.
   * </NO-COMMIT> */
  /**
   * Persists one appearance change on the document-owned container.
   *
   * @param patch - Validated appearance fields to update.
   * @returns The updated container node.
   */
  const update = (patch: Partial<SideNoteAppearance>) => {
    if (!getStoredSideNoteContainer(panel.editor.getDocument(), rootBlockId)) {
      throw new Error("Side note container is outside side-block storage");
    }
    return panel.editor.blocks.updateBlock(rootBlockId, { props: patch });
  };
  return (
    <div className="demo-side-note-settings">
      <div className="demo-side-note-settings-heading">
        <span>Side note</span>
        <strong>Appearance</strong>
      </div>
      <label>
        Appearance
        <select
          aria-label="Appearance"
          value={appearance.appearance}
          /* <NO-COMMIT>
           * Режим editor меняет только одно поле. После возврата к card снова
           * видны прежние заливка, цвет контура и пунктир.
           * </NO-COMMIT> */
          onChange={(event) =>
            update({ appearance: appearanceSchema.shape.appearance.parse(event.target.value) })
          }
        >
          <option value="card">Bento card</option>
          <option value="editor">Borderless editor</option>
        </select>
      </label>
      <div className="demo-side-note-color-field">
        <span>Fill color</span>
        <BlockColorPalette
          label="Fill color"
          value={appearance.fill === "default" ? "" : appearance.fill}
          /* <NO-COMMIT>
           * Для кнопки Default палитра отдаёт пустую строку. В свойствах
           * заметки это default, тогда как выбор ∅ сохраняется буквально как
           * transparent.
           * </NO-COMMIT> */
          onChange={(value) =>
            update({ fill: appearanceSchema.shape.fill.parse(value || "default") })
          }
        />
      </div>
      <div className="demo-side-note-color-field">
        <span>Border color</span>
        <BlockColorPalette
          label="Border color"
          value={appearance.borderColor === "default" ? "" : appearance.borderColor}
          /* <NO-COMMIT>
           * Отдельное поле borderColor позволяет скрыть контур независимо от
           * заливки. Default восстанавливает цвет границ темы при сохранённом
           * цветном фоне.
           * </NO-COMMIT> */
          onChange={(value) =>
            update({ borderColor: appearanceSchema.shape.borderColor.parse(value || "default") })
          }
        />
      </div>
      <label>
        Border style
        <select
          aria-label="Border style"
          value={appearance.borderStyle}
          /* <NO-COMMIT>
           * Допустимы только solid и dashed. Смена стиля не сбрасывает цвет: и
           * рамка, и штрихи берут его из одного поля контейнера.
           * </NO-COMMIT> */
          onChange={(event) =>
            update({ borderStyle: appearanceSchema.shape.borderStyle.parse(event.target.value) })
          }
        >
          <option value="solid">Solid</option>
          <option value="dashed">Dashed</option>
        </select>
      </label>
      <label className="demo-side-note-toggle">
        <input
          type="checkbox"
          checked={appearance.animated}
          disabled={appearance.borderStyle !== "dashed"}
          /* <NO-COMMIT>
           * При сплошной рамке флажок отключён, но значение не сбрасывается.
           * После возврата к пунктиру прежний выбор анимации снова действует.
           * </NO-COMMIT> */
          onChange={(event) => update({ animated: event.target.checked })}
        />{" "}
        Animate dashes
      </label>
    </div>
  );
}

/* <NO-COMMIT>
 * Контракт редактора выводится из операции, которая создаёт контейнер и
 * привязку. Изменение требований этой операции отразится и на вызывающем демо.
 * </NO-COMMIT> */
/** Editor contract already required by general editable side-block creation. */
type EditableSideBlockEditor = Parameters<typeof createEditableSideBlock>[0];
/* <NO-COMMIT>
 * Демо добавляет к созданию заметки две зависимости: выбор первого авторского
 * якоря и фабрику пишущего блока с настройками текущего редактора.
 * </NO-COMMIT> */
/** Operations used to create the note association and its document subtree. */
type SideBlockDemoEditor = EditableSideBlockEditor &
  Pick<ReactEditorApi, "defaultWritingBlockFactory"> & {
    /* <NO-COMMIT>
     * Для примера нужны только непосредственные дети pageRootId. Полный обход
     * документа мог бы выбрать содержимое другой заметки как авторский якорь.
     * </NO-COMMIT> */
    /** Combines editable creation with the page-child read used by demo seeding. */
    readonly blocks: Pick<ReactEditorApi["blocks"], "getChildIds">;
  };

/* <NO-COMMIT>
 * Новый контейнер создаётся под корнем хранилища и получает свою запись у
 * якоря. Текст первого ребёнка не хранится в этой записи, поэтому редактируется
 * обычными командами Page.
 * </NO-COMMIT> */
/**
 * Creates a note association and its independent document subtree together.
 *
 * @param editor - Editor owning the document and block creation policy.
 * @param anchorId - Document block that anchors the note.
 * @param placement - Requested position relative to its anchor.
 * @param spacing - Whether the note reserves space in the page layout.
 * @param content - Optional initial text for its first block.
 * @returns Creates the note and its subtree in one history batch.
 */
function createSideNote(
  editor: SideBlockDemoEditor,
  anchorId: string,
  placement: "left" | "right" | "full",
  spacing: "flow" | "reserve",
  content?: string,
): void {
  const input = editor.defaultWritingBlockFactory.createEmptyBlock();
  createEditableSideBlock(editor, {
    anchorId,
    type: "note",
    placement,
    spacing,
    container: {
      type: SIDE_NOTE_CONTAINER_TYPE,
      /* <NO-COMMIT>
       * При создании из меню сохраняем начальное содержимое фабрики. Если
       * пример передал текст, заменяем только content. Явно переданная пустая
       * строка также допустима.
       * </NO-COMMIT> */
      children: [{ ...input, content: content ?? input.content }],
    },
  });
}

/* <NO-COMMIT>
 * Для выбора пунктов меню достаточно корня текущего представления и чтения
 * документа. Одинаковый редактор может обслуживать основную Page и панель
 * заметки.
 * </NO-COMMIT> */
/** Panel identity needed to distinguish the prepared page from nested occurrences. */
interface SideBlockPagePanel {
  /* <NO-COMMIT>
   * Это скрытый корень вызывающей панели. В подготовленном документе только
   * совпадение с pageRootId указывает на основную страницу.
   * </NO-COMMIT> */
  /** Hidden root selected by the current panel, when scoped. */
  readonly rootBlockId?: string;
  /* <NO-COMMIT>
   * Документ берём у вызывающей панели, поскольку в демо могут быть открыты
   * несколько документов со своими служебными корнями.
   * </NO-COMMIT> */
  /** Editor whose document owns the side-block topology. */
  readonly editor: {
    /* <NO-COMMIT>
     * Здесь достаточно функции чтения. Проверка получает ID из текущих данных
     * документа даже после повторного открытия панели.
     * </NO-COMMIT> */
    /**
     * Returns topology capabilities borrowed from the panel's fixed document.
     *
     * @returns Document reads needed to validate the prepared roots.
     */
    getDocument(): Parameters<typeof getSideBlockPage>[0];
  };
}

/* <NO-COMMIT>
 * В подготовленном документе команды доступны у панели с точным pageRootId. Для
 * документа без пары корней остаётся обычная верхняя панель с rootBlockId
 * равным undefined.
 * </NO-COMMIT> */
/**
 * Reports whether extension creation menus belong to the current page occurrence.
 *
 * Prepared documents use their explicit page root. Unprepared documents retain
 * the original unscoped top-level behavior used by lightweight side renderers.
 *
 * @param panel - Current panel and its fixed document editor.
 * @returns Whether side-block creation UI may appear in this occurrence.
 */
function isSideBlockPagePanel(panel: SideBlockPagePanel): boolean {
  const topology = getSideBlockPage(panel.editor.getDocument());
  return topology ? panel.rootBlockId === topology.pageRootId : panel.rootBlockId === undefined;
}

/* <NO-COMMIT>
 * Раскладка и обе регистрации типов должны получить один реестр. Иначе
 * сохранённая запись появится в данных документа, но её карточку нечем будет
 * нарисовать.
 * </NO-COMMIT> */
/**
 * Adds comments and example note renderers to the optional side-block demo.
 *
 * @param includeComments - Whether to install the comments example and canvas sidebar.
 * @param registry - Shared registry for this demo editor, created by default.
 * @returns Shared side layout, optional comments, and note-creation commands.
 */
export function demoSideBlockExtensions(
  includeComments: boolean,
  registry = new SideLayoutRegistry(),
): ReactEditorExtension[] {
  return [
    sideLayoutExtension({
      registry,
      defaultWidth: 220,
      layout: { connectors: DEFAULT_DEMO_SIDE_BLOCK_CONNECTOR_MODE },
    }),
    /* <NO-COMMIT>
     * Флаг добавляет расширение обсуждений, в том числе панель холста. Действие
     * Add comment для обычного блока и рендерер Page демо регистрирует
     * независимо.
     * </NO-COMMIT> */
    ...(includeComments
      ? [commentsExtension({ author: { id: "demo-user", name: "Demo User" } })]
      : []),
    demoSideNoteCommands(registry),
    demoCommentMenu(registry),
  ];
}

/* <NO-COMMIT>
 * Добавляем ветку в контекстное меню блока страницы. Обсуждение на холсте
 * использует другой тип якоря и подключается отдельным расширением.
 * </NO-COMMIT> */
/**
 * Registers the comment renderer and its creation action in the demo's page block menu.
 *
 * @param registry - Registration capability shared with the side-block view.
 * @returns The extension that owns the menu registration.
 */
function demoCommentMenu(registry: Pick<SideLayoutRegistry, "register">): ReactEditorExtension {
  return {
    id: "demo.comment-menu",
    /* <NO-COMMIT>
     * При установке создаются две регистрации с разными владельцами снятия.
     * Cleanup снимает рендерер, возвращённая функция отключает действие меню.
     * </NO-COMMIT> */
    setup: (editor) => {
      editor.extensions.registerCleanup(
        registry.register({
          type: COMMENT_SIDE_BLOCK_TYPE,
          render: createCommentSideBlockRenderer({
            author: { id: "demo-user", name: "Demo User" },
          }),
          /* <NO-COMMIT>
           * Верх ветки остаётся у строки, когда приходят ответы. Слой comments
           * разводит соседние обсуждения, но допускает наложение заметки из
           * независимого слоя.
           * </NO-COMMIT> */
          layout: { alignment: "top", layers: ["comments"], offset: 0 },
        }),
      );
      return editor.blockContextMenu.register({
        id: "demo.add-comment",
        title: "Add comment",
        order: 18,
        /* <NO-COMMIT>
         * Нужны блочная поверхность, основная страница и существующий ID.
         * Поэтому одноимённый блок вложенной панели не получает действие
         * создания обсуждения.
         * </NO-COMMIT> */
        /**
         * Limits comments to document blocks in the main page panel.
         *
         * @param context - Clicked block and its panel.
         * @returns Whether the block can anchor a visible comment.
         */
        isAvailable: ({ reactPanel, blockId }) =>
          reactPanel.getSurfaceType() === "block" &&
          isSideBlockPagePanel(reactPanel) &&
          reactPanel.editor.getDocument().blocks.hasBlock(blockId),
        /* <NO-COMMIT>
         * Команда привязывает ветку к выбранному ID как к блоку. Пометка block
         * отличает её от ветки у элемента Edgeless даже при совпадающем ID.
         * </NO-COMMIT> */
        /**
         * Creates a right-side comment that reserves space for its thread.
         *
         * @param context - Clicked block and its owning panel.
         * @returns Creates the persisted comment thread.
         * @throws If the anchor or comment data cannot be stored.
         */
        execute: ({ reactPanel, blockId }) => {
          createCommentThread(reactPanel.editor.getDocument(), blockId, "block");
        },
      });
    },
  };
}

/* <NO-COMMIT>
 * Команды создают содержимое именно типа note. Вместе с ними регистрируются
 * рендерер привязки и обычный тип блока для её редактируемого дерева.
 * </NO-COMMIT> */
/**
 * Registers demo commands and menu actions that create side notes.
 *
 * @param registry - Registration capability shared with the side-block view.
 * @returns The extension owning the note command and menu registrations.
 */
function demoSideNoteCommands(
  registry: Pick<SideLayoutRegistry, "register">,
): ReactEditorExtension {
  return {
    id: "demo.side-notes",
    /* <NO-COMMIT>
     * Подписанная на реестр раскладка подхватывает и уже сохранённые записи
     * note. Снятие регистрации убирает их представления, не удаляя данные
     * документа.
     * </NO-COMMIT> */
    setup: (editor) => {
      editor.extensions.registerCleanup(
        registry.register({
          type: "note",
          render: SideNote,
          /* <NO-COMMIT>
           * При offset=0 заметка примыкает к соответствующему краю Page. На
           * одной стороне другие notes уступают ей место, а комментарий из слоя
           * comments может оказаться на той же высоте.
           * </NO-COMMIT> */
          layout: { layers: ["notes"], offset: 0 },
        }),
      );
      /* <NO-COMMIT>
       * Свойства оформления проверяются схемой типа блока. Рендерер контейнера
       * и общее поведение пустого контейнера остаются доступными при прямом
       * показе этого блока.
       * </NO-COMMIT> */
      const removeContainer = editor.blockTypes.register({
        definition: {
          type: SIDE_NOTE_CONTAINER_TYPE,
          title: "Side note",
          propSchema: appearanceSchema,
        },
        render: SideNoteContainer,
        behavior: new SideNoteContainerBehavior(),
      });
      const removeFlow = editor.slashCommands.register({
        id: "side-note.flow",
        title: "Side note (flow)",
        group: "Actions",
        /* <NO-COMMIT>
         * Слеш-команда требует действующего якоря основной панели. При
         * редактировании ребёнка заметки не появляется команда создания
         * вложенной заметки.
         * </NO-COMMIT> */
        isAvailable: ({ reactPanel, blockId }) =>
          isSideBlockPagePanel(reactPanel) &&
          reactPanel.editor.getDocument().blocks.hasBlock(blockId),
        /* <NO-COMMIT>
         * Правая заметка flow может вырасти ниже своей строки. Следующий абзац
         * основной страницы при этом сохраняет положение.
         * </NO-COMMIT> */
        execute: ({ reactPanel, blockId }) => {
          createSideNote(reactPanel.editor, blockId, "right", "flow");
        },
      });
      const removeFull = editor.slashCommands.register({
        id: "side-note.full",
        title: "Full-width note",
        group: "Actions",
        /* <NO-COMMIT>
         * Проверяем тот же корень и для full: растягивание на ширину страницы
         * меняет размещение карточки, но не делает ребёнка заметки допустимым
         * якорем.
         * </NO-COMMIT> */
        isAvailable: ({ reactPanel, blockId }) =>
          isSideBlockPagePanel(reactPanel) &&
          reactPanel.editor.getDocument().blocks.hasBlock(blockId),
        /* <NO-COMMIT>
         * Full определяет ширину, reserve — место по вертикали. Здесь задаём
         * оба, чтобы следующая строка страницы действительно сдвинулась ниже
         * карточки.
         * </NO-COMMIT> */
        execute: ({ reactPanel, blockId }) => {
          createSideNote(reactPanel.editor, blockId, "full", "reserve");
        },
      });
      /* <NO-COMMIT>
       * Сторона задаётся самим выбранным пунктом. Для привязок слева и справа
       * используются отдельные ID команд и отдельные функции снятия
       * регистрации.
       * </NO-COMMIT> */
      const removeMenuActions = (["left", "right"] as const).map((placement) =>
        editor.blockContextMenu.register({
          id: `side-note.${placement}`,
          title: `Add note to ${placement}`,
          order: 16,
          /* <NO-COMMIT>
           * У блока в заметке или на холсте меню может открыться, однако эти
           * два пункта предназначены для существующего блока основной Page.
           * </NO-COMMIT> */
          /**
           * Restricts note creation to document blocks in the page panel.
           *
           * @param context - Panel and clicked block captured when the menu opened.
           * @returns Whether the clicked block can anchor a visible note.
           */
          isAvailable: ({ reactPanel, blockId }) =>
            reactPanel.getSurfaceType() === "block" &&
            isSideBlockPagePanel(reactPanel) &&
            reactPanel.editor.getDocument().blocks.hasBlock(blockId),
          /* <NO-COMMIT>
           * Из меню создаётся flow-заметка именно с выбранной стороны. Две
           * записи у одного якоря имеют независимые контейнеры, и удаление
           * одной оставляет текст другой.
           * </NO-COMMIT> */
          /**
           * Creates an editable note beside the clicked block.
           *
           * @param context - Panel and clicked block captured when the menu opened.
           * @returns Creates a flowing note in the invoking document.
           * @throws If the document rejects the side-block data.
           */
          execute: ({ reactPanel, blockId }) => {
            createSideNote(reactPanel.editor, blockId, placement, "flow");
          },
        }),
      );
      /* <NO-COMMIT>
       * Порядок 17 ставит разделитель после двух пунктов заметок с порядком 16
       * и перед действием Add comment с порядком 18.
       * </NO-COMMIT> */
      const removeMenuSeparator = editor.blockContextMenu.register({
        id: "separator.side-notes",
        title: "Side notes",
        kind: "separator",
        order: 17,
        /* <NO-COMMIT>
         * Повторяем условия доступности обоих пунктов. Тогда внутри вложенной
         * панели скрываются и действия, и отдельный разделитель без
         * содержимого.
         * </NO-COMMIT> */
        /**
         * Shows the separator only when the note actions are available.
         *
         * @param context - Panel and clicked block captured when the menu opened.
         * @returns Whether the clicked block can anchor a visible note.
         */
        isAvailable: ({ reactPanel, blockId }) =>
          reactPanel.getSurfaceType() === "block" &&
          isSideBlockPagePanel(reactPanel) &&
          reactPanel.editor.getDocument().blocks.hasBlock(blockId),
      });
      /* <NO-COMMIT>
       * При снятии расширения меню и команды больше не предлагают создавать
       * блок снятого типа. Сохранённые в документе заметки остаются данными.
       * </NO-COMMIT> */
      return () => {
        removeMenuSeparator();
        /* <NO-COMMIT>
         * Отдельно вызываем обе функции снятия: левая и правая команды
         * зарегистрированы независимо, хотя используют один обработчик
         * создания.
         * </NO-COMMIT> */
        removeMenuActions.forEach((remove) => remove());
        removeFull();
        removeFlow();
        removeContainer();
      };
    },
  };
}

/* <NO-COMMIT>
 * У левой и правой заметок общий якорь — первый авторский блок. Текст каждой
 * хранится в первом ребёнке её собственного контейнера, поэтому ввод слева
 * оставляет правую заметку без изменений.
 * </NO-COMMIT> */
/**
 * Adds one editable flow note on each side of the first journal block.
 *
 * @param editor - Borrowed editor whose journal has already been seeded.
 * @returns Creates the example records when a root block exists.
 */
export function seedDemoSideBlocks(editor: SideBlockDemoEditor): void {
  const topology = getSideBlockPage(editor.getDocument());
  /* <NO-COMMIT>
   * Отсутствие подготовленных корней означает ошибку порядка инициализации.
   * Пустая подготовленная страница корректна: без первого авторского блока
   * просто нет якоря для примеров.
   * </NO-COMMIT> */
  if (!topology) {
    throw new Error("Prepare the side-block page before seeding demo side blocks");
  }
  const anchorId = editor.blocks.getChildIds(topology.pageRootId)[0];
  if (!anchorId) {
    return;
  }
  createSideNote(editor, anchorId, "left", "flow", "A note on the left.");
  createSideNote(editor, anchorId, "right", "flow", "A note on the right.");
}

/* <NO-COMMIT>
 * Присоединяющаяся вкладка должна получить ID создателя, даже если открыла
 * документ до первого обновления. Иначе две внешне одинаковые страницы начнут
 * редактировать разные ветви.
 * </NO-COMMIT> */
/**
 * Waits for the synchronized initializer to publish a valid side-block page.
 *
 * The follower never creates competing roots and removes both listeners when
 * the topology arrives or the owning sync demo is cancelled.
 *
 * @param document - Follower model receiving updates from the synchronized initializer.
 * @param signal - Host lifetime that cancels an incomplete synchronization.
 * @returns A promise resolving to the validated topology published by the initializer.
 * @throws If the host aborts before a valid topology arrives.
 */
export function waitForSideBlockPage(
  document: DocumentModel,
  signal: AbortSignal,
): Promise<SideBlockPage> {
  const existing = getSideBlockPage(document);
  /* <NO-COMMIT>
   * Когда оба корня уже действительны, возвращаем их сразу без подписки. Это
   * обычный путь повторного открытия синхронизированного документа.
   * </NO-COMMIT> */
  if (existing) {
    return Promise.resolve(existing);
  }
  /* <NO-COMMIT>
   * Для ещё пустой реплики нет собственного срока ожидания. Оно кончится, когда
   * документ сообщит действительную пару корней или владелец отменит открытие.
   * </NO-COMMIT> */
  return new Promise((resolve, reject) => {
    /* <NO-COMMIT>
     * Функция снятия хранится рядом с обработчиками обоих исходов. После
     * подписки здесь окажется освобождение именно этого слушателя документа.
     * </NO-COMMIT> */
    let unsubscribe: () => void = () => undefined;
    /* <NO-COMMIT>
     * И успех, и отмена снимают слушателя документа и обработчик abort. Позднее
     * обновление комнаты не должно возвращаться к закрываемой панели.
     * </NO-COMMIT> */
    const finish = () => {
      unsubscribe();
      signal.removeEventListener("abort", abort);
    };
    /* <NO-COMMIT>
     * Присутствия метаданных мало: читающая функция проверяет разные ID, типы и
     * корневое положение обоих блоков. Промежуточные обновления оставляют
     * ожидание активным.
     * </NO-COMMIT> */
    const refresh = () => {
      const page = getSideBlockPage(document);
      if (page) {
        finish();
        resolve(page);
      }
    };
    /* <NO-COMMIT>
     * При закрытии владельца реплика может так и не получить страницу. Передаём
     * причину отмены наружу, чтобы код открытия освободил уже полученный
     * редактор.
     * </NO-COMMIT> */
    const abort = () => {
      finish();
      reject(signal.reason);
    };
    unsubscribe = document.subscribe(refresh);
    signal.addEventListener("abort", abort, { once: true });
    /* <NO-COMMIT>
     * Между первым чтением и подпиской могли появиться корни или сработать
     * отмена. Повторная проверка не даёт зависнуть в ожидании уже произошедшего
     * события.
     * </NO-COMMIT> */
    if (signal.aborted) {
      abort();
    } else {
      refresh();
    }
  });
}
