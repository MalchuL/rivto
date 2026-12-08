/* <NO-COMMIT>
 * Страница сопоставляет сохранённые привязки со строками собственной панели.
 * Геометрия зависит от смонтированных узлов: один и тот же блок может
 * одновременно встречаться в основном тексте и во вложении.
 * </NO-COMMIT> */
import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentType,
  type CSSProperties,
  type ReactNode,
} from "react";
import { BLOCK_EDITOR_CLASSES } from "@chulane/rivto-page";
import { useEditorRoot, useReactPanel } from "../../hooks";
import type { ReactEditorExtension } from "../../managers";
import type { SideBlockRendererProps } from "./types";
import { SideLayoutRegistry } from "./registry";
import { isInPanel, PanelDOM } from "../../panels/panel-dom";
import {
  deleteSideBlock,
  updateSideBlockData,
  updateSideBlockWidth,
  type SideBlock,
  type SideBlockStorage,
} from "../side-blocks/side-blocks-store";
import {
  assertSideLayoutOptions,
  getSideBlockConnectorPath,
  getSideBlockOffset,
  getSideBlockTops,
  type SideLayoutColumnOptions,
  type SideLayoutConnectorMode,
  type SideLayoutOptions,
} from "./geometry";
import {
  captureInlineStyle,
  restoreInlineStyle,
  setGeneratedCssPixels,
  type TrackedInlineStyle,
} from "./side-block-inline-style";
import { useSideBlocks } from "../side-blocks/use-side-blocks";
import {
  getSideBlockPage,
  SIDE_BLOCK_PAGE_TYPE,
  SIDE_BLOCK_STORAGE_TYPE,
} from "../side-blocks/side-block-page";
import { SideBlockWidthHandle } from "../side-blocks/side-block-width";
import {
  assertSideBlockWidth,
  MAX_SIDE_BLOCK_WIDTH,
  MIN_SIDE_BLOCK_WIDTH,
} from "../side-blocks/side-block-width-value";

/* <NO-COMMIT>
 * Через эту точку входа хост получает и реестр, и контракт его записей.
 * Раскладку и поставщиков типов связывает переданный экземпляр, поэтому для
 * установки нового типа не нужен менеджер редактора.
 * </NO-COMMIT> */
export { SideLayoutRegistry } from "./registry";
export type { SideBlockRendererProps, SideBlockRegistration } from "./types";

export type {
  SideLayoutColumnOptions,
  SideLayoutConnectorMode,
  SideLayoutOptions,
} from "./geometry";

/* <NO-COMMIT>
 * Хост может переключить линии на уже открытой странице через контекст React.
 * Режим не попадает в историю документа, поэтому отмена по-прежнему относится к
 * правкам содержимого.
 * </NO-COMMIT> */
/** Host override for the connector mode inside the current React subtree. */
export const SideLayoutConnectorModeContext = createContext<SideLayoutConnectorMode | undefined>(
  undefined,
);

/* <NO-COMMIT>
 * У корней страницы и хранилища есть типы в модели, но нет собственного
 * видимого содержимого. Их дочерние блоки отображает обычная раскладка Page в
 * соответствующей панели.
 * </NO-COMMIT> */
/**
 * Leaves extension-owned topology containers contentless when rendered directly.
 *
 * Their ordinary block children remain owned by the shared Page layout.
 *
 * @returns No custom content for the hidden structural container.
 */
function SideBlockTopologyContainer() {
  return null;
}

/* <NO-COMMIT>
 * Один экземпляр реестра связывает раскладку с расширениями, поставляющими
 * типы. Общую ширину и правила столкновений хост передаёт отдельно от записей
 * документа.
 * </NO-COMMIT> */
/** Shared presentation settings for the side-block extension. */
export interface SideLayoutExtensionOptions {
  /* <NO-COMMIT>
   * Раскладка читает тип и следит за версией. Право снять тип остаётся у
   * расширения, которое его зарегистрировало; размонтирование страницы снимает
   * только её подписку.
   * </NO-COMMIT> */
  /** Registry shared with the host extensions that register cards. Defaults to an empty registry. */
  readonly registry?: Pick<SideLayoutRegistry, "get" | "revision" | "subscribe">;
  /* <NO-COMMIT>
   * Правила размещения применяются к текущему представлению. Например, смена
   * режима линий у хоста не требует переписывать каждую сохранённую карточку.
   * </NO-COMMIT> */
  /** Presentation-only positioning rules; both columns default to centered downward layout. */
  readonly layout?: SideLayoutOptions;
  /* <NO-COMMIT>
   * Если у карточки ещё нет своей ширины, можно задать общую при установке.
   * Отмена первого изменения ширины вернёт этот размер без записи числа в
   * карточку.
   * </NO-COMMIT> */
  /** Default preferred side-column width in CSS pixels; host CSS remains authoritative when omitted. */
  readonly defaultWidth?: number;
}

/* <NO-COMMIT>
 * Эти переменные принадлежат оболочке. Ширину во время жеста временно задаёт
 * ручка, поэтому промежуточные размеры можно показать без записи в документ.
 * </NO-COMMIT> */
/** Inline preference consumed by the responsive side-column width rule. */
interface SideBlockItemStyle extends CSSProperties {
  /* <NO-COMMIT>
   * Эта переменная задаёт расстояние от края, не затрагивая ширину. При
   * растягивании наружу остаётся прежним зазор между страницей и ближней гранью
   * карточки.
   * </NO-COMMIT> */
  /** Extension-owned horizontal distance for this item occurrence. */
  readonly "--rivto-side-block-offset"?: string;
  /* <NO-COMMIT>
   * Предпочтительный размер переживает сужение окна. Отдельный предел уменьшает
   * только видимую ширину и позволяет снова развернуть карточку, когда места
   * станет больше.
   * </NO-COMMIT> */
  /** Preferred width before host and viewport constraints are applied. */
  readonly "--rivto-side-block-preferred-width"?: string;
  /* <NO-COMMIT>
   * Предел зависит от стороны: у страницы, сдвинутой влево, левая заметка может
   * упереться в окно, хотя правая всё ещё помещается целиком.
   * </NO-COMMIT> */
  /** Side-specific viewport space beyond the page-facing edge. */
  readonly "--rivto-side-block-max-width"?: string;
}

/* <NO-COMMIT>
 * Помимо положения по вертикали хранится геометрия взаимодействия. Если при том
 * же верхе окно стало уже, ручка должна получить новый предел растягивания.
 * </NO-COMMIT> */
/** Absolute position of a mounted side block in its editor occurrence. */
interface SideBlockPosition {
  /* <NO-COMMIT>
   * Это расстояние от верха обёртки, а не порядковый номер строки. Перенос
   * якоря выше в документе перемещает карточку с тем же ID.
   * </NO-COMMIT> */
  /** Top offset from the editor boundary in CSS pixels. */
  readonly top: number;
  /* <NO-COMMIT>
   * Путь отсутствует у полноширинной вставки и при выключенных линиях. Оболочку
   * и её рендерер в обоих случаях по-прежнему можно показать.
   * </NO-COMMIT> */
  /** Connector path in coordinates relative to the side item, when a handle is mounted. */
  readonly connector?: string;
  /* <NO-COMMIT>
   * Начало жеста берётся из фактической ширины: при узком окне она уже может
   * быть меньше значения, сохранённого в документе.
   * </NO-COMMIT> */
  /** Current rendered item width in local CSS pixels. */
  readonly width: number;
  /* <NO-COMMIT>
   * Максимум передаётся ручке даже при прежней ширине карточки. Иначе после
   * изменения окна ручка разрешила бы растянуть её до старой границы.
   * </NO-COMMIT> */
  /** Available viewport width beyond the item's pinned page-facing edge. */
  readonly maximumWidth: number;
}

/* <NO-COMMIT>
 * Подписке на геометрию важны якорь, положение и настройки регистрации. Новый
 * текст при тех же параметрах не должен снимать текущий резерв строки; рост
 * оболочки заметит ResizeObserver.
 * </NO-COMMIT> */
/** Fields that affect the placement of one side-block component. */
type SideBlockLayout = Pick<SideBlock, "id" | "anchorId" | "spacing" | "placement"> & {
  /* <NO-COMMIT>
   * Явная привязка типа к верху удерживает начало отдельной ветки у строки при
   * добавлении ответа, даже если остальные карточки стороны центрируются.
   * </NO-COMMIT> */
  /** Host alignment for this renderer type, or undefined to use the column default. */
  readonly alignment?: SideLayoutColumnOptions["alignment"];
  /* <NO-COMMIT>
   * Список описывает участие в столкновениях. У карточки с двумя именами
   * по-прежнему одна высота и одна позиция в таблице измерений.
   * </NO-COMMIT> */
  /** Host collision layers, or undefined for the shared default layer. */
  readonly layers?: readonly string[];
  /* <NO-COMMIT>
   * Изменение отступа типа сдвигает ближнюю грань и тем самым меняет как длину
   * линии, так и место до края окна. При таком изменении геометрию нужно
   * получить заново.
   * </NO-COMMIT> */
  /** Type-specific horizontal offset tracked because it changes connector geometry. */
  readonly offset?: number;
};

/* <NO-COMMIT>
 * На время одного прохода сохраняются и DOM-узлы, и их прямоугольники. Строка
 * нужна для резерва, а оболочка и внутренние карточки дают разные цели для
 * линий.
 * </NO-COMMIT> */
/** Measured geometry for one visible side-block layout descriptor. */
interface SideBlockMeasurement extends SideBlockLayout {
  /* <NO-COMMIT>
   * Несколько привязок к одному якорю указывают на одну строку DOM. Это
   * позволяет собрать их выступы до записи единственного отступа на каждом краю
   * строки.
   * </NO-COMMIT> */
  /** Anchor's own row, excluding its descendants. */
  readonly row: HTMLElement;
  /* <NO-COMMIT>
   * Измеряется общая оболочка зарегистрированного компонента. Даже рендерер без
   * собственных размеченных карточек имеет границы для размещения и соединения.
   * </NO-COMMIT> */
  /** Side component whose height is measured. */
  readonly item: HTMLElement;
  /* <NO-COMMIT>
   * Из экранного верха строки вычитается верх обёртки. Тогда массив можно
   * упорядочить по фактическим строкам и задать top прямо в координатах CSS.
   * </NO-COMMIT> */
  /** Anchor row's top relative to the boundary, in CSS pixels. */
  readonly top: number;
  /* <NO-COMMIT>
   * Полноширинная вставка начинается под нижним краем строки. Для боковой
   * карточки этот же край определяет, какая часть её высоты уже помещается
   * рядом с текстом.
   * </NO-COMMIT> */
  /** Anchor row's bottom relative to the boundary, in CSS pixels. */
  readonly bottom: number;
  /* <NO-COMMIT>
   * Высота относится ко всей оболочке. Новый ответ в обсуждении может увеличить
   * её без изменения самого блока-якоря.
   * </NO-COMMIT> */
  /** Side component's height in CSS pixels. */
  readonly height: number;
  /* <NO-COMMIT>
   * Линия заканчивается на ближайшем физическом краю строки. Ширина обёртки
   * страницы здесь не заменит границы самой строки, особенно для вложенного
   * блока.
   * </NO-COMMIT> */
  /** Anchor row bounds from the current layout pass. */
  readonly rowBounds: DOMRect;
  /* <NO-COMMIT>
   * От левого и верхнего краёв оболочки отсчитываются точки пути, а расстояние
   * до края окна задаёт доступную ширину для растягивания.
   * </NO-COMMIT> */
  /** Side component bounds from the current layout pass. */
  readonly itemBounds: DOMRect;
  /* <NO-COMMIT>
   * В режиме first достаточно наблюдать первую внутреннюю карточку. Если её
   * удалить, изменение состава DOM запустит поиск и наблюдение за новой первой.
   * </NO-COMMIT> */
  /** Cards whose size can affect the selected connector mode. */
  readonly connectorCards: readonly HTMLElement[];
}

/* <NO-COMMIT>
 * У отступа есть два исходных значения: вычисленное число для прибавления
 * резерва и авторское inline-объявление для освобождения места после удаления
 * карточки.
 * </NO-COMMIT> */
/** Original inline margin retained while the side layout owns extra space. */
interface OriginalMargin extends TrackedInlineStyle {
  /* <NO-COMMIT>
   * Базу берём один раз до применения резерва. Иначе при каждом измерении
   * длинной ветки прежний добавленный отступ снова учитывался бы как авторский.
   * </NO-COMMIT> */
  /** Computed margin before the layout added reserved space, in CSS pixels. */
  readonly computed: number;
}

/* <NO-COMMIT>
 * Строка может выступать только с одного края, например при росте комментария
 * вниз. Поэтому верхнее и нижнее объявления сохраняются и восстанавливаются
 * независимо.
 * </NO-COMMIT> */
/** Original row margins indexed by the edge where side cards reserve space. */
type SideBlockMargins = Record<"margin-top" | "margin-bottom", Map<HTMLElement, OriginalMargin>>;

/* <NO-COMMIT>
 * Расширение связывает служебные типы с блочной поверхностью и подключает
 * обёртку Page. Конкретный рендерер заметки или обсуждения появляется через
 * реестр, в том числе уже после установки.
 * </NO-COMMIT> */
/**
 * Installs a shared side-content layout for page editor views.
 *
 * Components are selected by persisted type, and the extension registration owns
 * the surface wrapper. Layout options affect presentation only and default to
 * centered, downward-stacked columns. Embedded views do not read or render
 * side-block data.
 *
 * @param options - Optional presentation settings shared by registered cards.
 * @returns Extension registering the editor-view layout.
 * @throws If defaultWidth is outside 120 through 960 CSS pixels or a configured
 * side offset is not a finite number.
 */
export function sideLayoutExtension(
  options: SideLayoutExtensionOptions = {},
): ReactEditorExtension {
  /* <NO-COMMIT>
   * Проверка выполняется при вызове фабрики. Если отступ справа бесконечен или
   * ширина вне допустимых границ, ни один из двух типов и обёртка ещё не
   * зарегистрированы.
   * </NO-COMMIT> */
  if (options.defaultWidth !== undefined) {
    assertSideBlockWidth(options.defaultWidth, "Side-block defaultWidth");
  }
  assertSideLayoutOptions(options.layout);
  /* <NO-COMMIT>
   * Запасной реестр создаётся на вызов фабрики. Для позднего подключения
   * рендереров хост передаёт свой реестр и в раскладку, и поставщикам типов.
   * </NO-COMMIT> */
  const registry = options.registry ?? new SideLayoutRegistry();
  /* <NO-COMMIT>
   * Вложение может показывать тот же блок, что и основная страница. Проверка
   * корня панели оставляет боковую карточку у авторской страницы в единственном
   * экземпляре.
   * </NO-COMMIT> */
  /* <NO-COMMIT>
   * Обёртка получает уже собранное дерево страницы. При пропуске вложенной
   * панели оно возвращается целиком, со всеми её блоками и собственными
   * расширениями.
   * </NO-COMMIT> */
  /**
   * Places the registered editor surface inside its side-content boundary.
   *
   * @param props - Surface and other extension content to retain unchanged.
   * @param props.children - The wrapped surface subtree.
   * @returns The surface and its side blocks, or only the surface in an embedding.
   */
  function SideLayoutBoundary({ children }: { readonly children?: ReactNode }) {
    const panel = useReactPanel();
    const topology = getSideBlockPage(panel.editor.getDocument());
    const displaysPreparedPage = topology?.pageRootId === panel.rootBlockId;
    // Unprepared documents retain the original top-level layout. Prepared
    // documents render side content only around their explicitly scoped page.
    /* <NO-COMMIT>
     * После подготовки право на показ определяет совпадение ID корня с корнем
     * авторской страницы. Для документа без служебной структуры достаточно
     * панели без заданного корня.
     * </NO-COMMIT> */
    if (topology ? !displaysPreparedPage : panel.rootBlockId !== undefined) {
      return children;
    }
    return (
      <SideLayoutView
        registry={registry}
        layout={options.layout}
        defaultWidth={options.defaultWidth}
      >
        {children}
      </SideLayoutView>
    );
  }

  return {
    id: "editor.side-layout",
    /* <NO-COMMIT>
     * Оба служебных типа регистрируются в редакторе при setup. Обёртка
     * привязана только к блочной поверхности, поэтому измерение строк Page не
     * запускается вокруг холста Edgeless.
     * </NO-COMMIT> */
    setup: (editor) => {
      const releasePage = editor.blockTypes.register({
        definition: { type: SIDE_BLOCK_PAGE_TYPE, title: "Side-block page" },
        render: SideBlockTopologyContainer,
      });
      const releaseStorage = editor.blockTypes.register({
        definition: { type: SIDE_BLOCK_STORAGE_TYPE, title: "Side-block storage" },
        render: SideBlockTopologyContainer,
      });
      const releaseWrapper = editor.surfaces.registerEditorWrapper(SideLayoutBoundary, "block");
      /* <NO-COMMIT>
       * Сначала снимается обёртка блочной поверхности, затем обе регистрации
       * типов. Сами привязки в документе после отключения можно снова показать
       * при следующей установке.
       * </NO-COMMIT> */
      return () => {
        releaseWrapper();
        releaseStorage();
        releasePage();
      };
    },
  };
}

/* <NO-COMMIT>
 * Внутреннему представлению всегда передаётся выбранный экземпляр реестра.
 * Дерево страницы отдельно приходит от механизма обёрток и остаётся той же
 * поверхностью для ввода.
 * </NO-COMMIT> */
/** Props for one page occurrence's side-content boundary. */
interface SideLayoutViewProps extends SideLayoutExtensionOptions {
  /* <NO-COMMIT>
   * Внутри представления можно подписаться даже на пустой реестр. Поздняя
   * регистрация первого типа тогда обновит уже открытую страницу.
   * </NO-COMMIT> */
  /** Registry borrowed from the host scope. */
  readonly registry: NonNullable<SideLayoutExtensionOptions["registry"]>;
  /* <NO-COMMIT>
   * Дерево редактируемых блоков сохраняется отдельным дочерним узлом. Поэтому
   * карточка обсуждения может получать фокус вне текста якоря, оставаясь с ним
   * в одной раскладке.
   * </NO-COMMIT> */
  /** Existing surface subtree, rendered once. */
  readonly children?: ReactNode;
}

/* <NO-COMMIT>
 * Оболочки выводятся соседями основной поверхности, так что ввод текста в
 * обсуждении происходит за пределами дерева редактируемых блоков. Общий
 * родитель даёт им координаты якорей.
 * </NO-COMMIT> */
/**
 * Subscribes to the current document and renders lightweight side components.
 *
 * @param props - Shared layout preferences and existing page surface.
 * @param props.registry - Shared read-only access to renderer registrations.
 * @param props.layout - Optional positioning rules for each side column.
 * @param props.defaultWidth - Optional extension-owned side-column preference in CSS pixels.
 * @param props.children - Existing page surface and extensions.
 * @returns A surface and its independently interactive side-content layer.
 */
function SideLayoutView({
  registry,
  layout: layoutOptions,
  defaultWidth,
  children,
}: SideLayoutViewProps) {
  const panel = useReactPanel();
  const connectorMode = useContext(SideLayoutConnectorModeContext);
  /* <NO-COMMIT>
   * Переопределение из React меняет только способ рисовать линии. При
   * переключении с first на all сохраняются ID оболочек, состояние открытых
   * редакторов и история документа.
   * </NO-COMMIT> */
  const layout = useMemo(
    () =>
      connectorMode === undefined ? layoutOptions : { ...layoutOptions, connectors: connectorMode },
    [connectorMode, layoutOptions],
  );
  const { element: root } = useEditorRoot();
  const document = panel.editor.getDocument();
  const sideBlocks = useSideBlocks(document);
  /* <NO-COMMIT>
   * Снятие регистрации должно сразу убрать карточку с экрана, даже если данные
   * документа не изменились. Эту причину обновления даёт подписка на версию
   * реестра.
   * </NO-COMMIT> */
  const revision = useSyncExternalStore(
    /* <NO-COMMIT>
     * Подписка нужна и при пустом списке известных типов: рендерер для уже
     * сохранённой привязки может установиться после открытия страницы.
     * </NO-COMMIT> */
    (listener) => registry.subscribe(listener),
    /* <NO-COMMIT>
     * Номер версии стабилен между публикациями. React может многократно
     * запросить снимок без копирования таблицы и без ложного обновления от
     * новой ссылки.
     * </NO-COMMIT> */
    () => registry.revision,
    /* <NO-COMMIT>
     * Серверное чтение может использовать текущую версию без измерения
     * страницы. Наличие DOM потребуется позднее, когда будут вычисляться
     * позиции смонтированных оболочек.
     * </NO-COMMIT> */
    () => registry.revision,
  );
  const blocks = useMemo(
    /* <NO-COMMIT>
     * Поздняя регистрация даёт существующей карточке одновременно компонент и
     * его настройки, включая собственный отступ. Изменять данные для появления
     * карточки не требуется.
     * </NO-COMMIT> */
    () =>
      /* <NO-COMMIT>
       * Привязка к элементу холста не указывает на строку Page. Неизвестный тип
       * тоже пропускается, но его запись остаётся доступной для будущей
       * регистрации.
       * </NO-COMMIT> */
      sideBlocks.flatMap((block) => {
        if (block.anchorType !== "block") {
          return [];
        }
        const registration = registry.get(block.type);
        return registration ? [{ block, registration }] : [];
      }),
    [registry, revision, sideBlocks],
  );
  // Content edits must not tear down row reservations when geometry is unchanged.
  /* <NO-COMMIT>
   * Каждый ответ меняет содержимое обсуждения. Снимок только полей размещения
   * сохраняет действующий наблюдатель и отступы, пока не изменилась сама
   * привязка или её правила.
   * </NO-COMMIT> */
  const layoutSnapshot = JSON.stringify(
    /* <NO-COMMIT>
     * Изменившаяся высота текста не входит в этот ключ: её измеряют на оболочке
     * после отрисовки. Иначе каждый ввод сначала освобождал бы уже занятое
     * строкой место.
     * </NO-COMMIT> */
    blocks.map(({ block: { id, anchorId, spacing, placement }, registration }) => ({
      id,
      anchorId,
      spacing,
      placement,
      alignment: registration.layout?.alignment,
      layers: registration.layout?.layers,
      offset: registration.layout?.offset,
    })),
  );
  /* <NO-COMMIT>
   * Массив раскладки меняет ссылку только при изменении сериализованных полей.
   * Поэтому обновление текста не запускает очистку эффекта и восстановление
   * всех промежуточных отступов.
   * </NO-COMMIT> */
  const blockLayout = useMemo(
    () => JSON.parse(layoutSnapshot) as SideBlockLayout[],
    [layoutSnapshot],
  );
  const boundary = useRef<HTMLDivElement>(null);
  /* <NO-COMMIT>
   * В строковых ID допустимы имена вроде constructor и __proto__. У такой
   * таблицы нет унаследованных свойств, и неизвестный ID до первого замера
   * действительно даёт undefined.
   * </NO-COMMIT> */
  const [positions, setPositions] = useState<Record<string, SideBlockPosition>>(() =>
    Object.create(null),
  );
  useSideBlockLayout(boundary.current, root, blockLayout, layout, setPositions);

  return (
    <div
      ref={boundary}
      className="rivto-side-layout"
      data-side-layout
      data-has-side-blocks={blocks.length > 0}
    >
      <div className="rivto-side-layout-content">{children}</div>
      <div className="rivto-side-layout-layer">
        {/* <NO-COMMIT>
         * При перестановке заметок React сопоставляет карточки по сохранённому
         * ID. Поэтому локальный черновик остаётся в своей карточке, хотя место
         * её якоря в документе изменилось.
         * </NO-COMMIT> */}
        {blocks.map(({ block, registration }) => (
          <SideBlockItem
            key={block.id}
            block={block}
            position={positions[block.id]}
            component={registration.render}
            document={document}
            defaultWidth={defaultWidth}
            offset={getSideBlockOffset(block.placement, registration.layout?.offset, layout)}
          />
        ))}
      </div>
    </div>
  );
}

/* <NO-COMMIT>
 * Оболочка знает размеры и положение, а содержимое задаётся компонентом
 * регистрации. Оба обращаются к одной записи, поэтому у кнопки удаления и ручки
 * ширины один адресат.
 * </NO-COMMIT> */
/** Inputs for one positioned lightweight side component. */
interface SideBlockItemProps {
  /* <NO-COMMIT>
   * Оболочка читает сторону и предпочтительный размер из той же записи, которую
   * получает компонент. Положение типовой заметки не приходится дублировать
   * внутри её пользовательских данных.
   * </NO-COMMIT> */
  /** Current detached record. */
  readonly block: SideBlock;
  /* <NO-COMMIT>
   * Карточка нужна в DOM ещё до публикации первой позиции. Скрытая оболочка уже
   * имеет измеримые размеры и не успевает появиться у начала страницы.
   * </NO-COMMIT> */
  /** Measured position, absent when the anchor is not mounted. */
  readonly position?: SideBlockPosition;
  /* <NO-COMMIT>
   * Сюда попадает компонент текущей регистрации. При появлении нового типа уже
   * смонтированная раскладка знает, что измерять, даже если расширение не было
   * установлено при открытии документа.
   * </NO-COMMIT> */
  /** Host-registered renderer for the record type. */
  readonly component: ComponentType<SideBlockRendererProps>;
  /* <NO-COMMIT>
   * Оболочка сохраняет ширину отдельно от данных рендерера и связывает операции
   * с ID. Компонент типа может менять свои данные без доступа к размеру
   * соседних карточек.
   * </NO-COMMIT> */
  /** Borrowed history and plugin-data operations. */
  readonly document: SideBlockStorage;
  /* <NO-COMMIT>
   * Размер из настроек расширения остаётся запасным. Если отмена вернёт запись
   * без поля width, оболочка снова прочитает настройку хоста.
   * </NO-COMMIT> */
  /** Extension-owned preference used when this record has no override. */
  readonly defaultWidth?: number;
  /* <NO-COMMIT>
   * Неопределённый отступ оставляет зазор теме, явный ноль перекрывает её
   * значение. Поэтому проверка здесь различает отсутствие значения и число
   * ноль.
   * </NO-COMMIT> */
  /** Extension-owned distance from the editor edge for this item's side. */
  readonly offset?: number;
}

/* <NO-COMMIT>
 * Ручка, линия и содержимое относятся к одному ID, но только содержимое
 * принадлежит поставщику типа. Его смена не требует менять алгоритм измерения
 * сторон.
 * </NO-COMMIT> */
/**
 * Places one renderer outside the document surface and binds its mutations.
 *
 * @param props - Record, renderer, position, and borrowed document operations.
 * @param props.block - Current detached side-block record.
 * @param props.position - Measured top, or undefined for an unmounted anchor.
 * @param props.component - Renderer registered for this record's type.
 * @param props.document - Document owning the record and history.
 * @param props.defaultWidth - Extension preference used until this record is resized.
 * @param props.offset - Optional signed distance from the editor edge in CSS pixels.
 * @returns A positioned renderer hidden until its anchor can be measured.
 */
function SideBlockItem({
  block,
  position,
  component: Component,
  document,
  defaultWidth,
  offset,
}: SideBlockItemProps) {
  const [item, setItem] = useState<HTMLDivElement | null>(null);
  /* <NO-COMMIT>
   * Ручка получает операцию фиксации размера. Геометрия во время движения видна
   * в CSS, поэтому запись ширины не обязана повторяться при каждом движении
   * указателя.
   * </NO-COMMIT> */
  const updateWidth = useCallback(
    /* <NO-COMMIT>
     * Обработчик замыкает документ и ID этой оболочки. Когда во время жеста
     * рядом появляются или переставляются заметки, их индексы не влияют на
     * адрес записи ширины.
     * </NO-COMMIT> */
    (width: number) => {
      updateSideBlockWidth(document, block.id, width);
    },
    [document, block.id],
  );
  const preferredWidth = block.width ?? defaultWidth;
  const style: SideBlockItemStyle = {
    /* <NO-COMMIT>
     * После ухода виртуализированного якоря из DOM позиция снова исчезает.
     * Скрываем заметку даже при наличии собственных размеров и показываем её
     * после возвращения строки.
     * </NO-COMMIT> */
    top: position?.top ?? 0,
    visibility: position ? "visible" : "hidden",
    ...(offset === undefined ? {} : { "--rivto-side-block-offset": `${offset}px` }),
    /* <NO-COMMIT>
     * Сохранённое значение у full может оставаться в записи, но применяется
     * ширина страницы. Даже заметка с явными 400 пикселями займёт весь
     * доступный ряд.
     * </NO-COMMIT> */
    ...(preferredWidth === undefined || block.placement === "full"
      ? {}
      : {
          "--rivto-side-block-preferred-width": `${preferredWidth}px`,
          ...(position ? { "--rivto-side-block-max-width": `${position.maximumWidth}px` } : {}),
        }),
  };
  return (
    <div
      ref={setItem}
      className="rivto-side-block"
      data-side-block-id={block.id}
      data-side-block-placement={block.placement}
      data-side-block-spacing={block.spacing}
      style={style}
    >
      {position?.connector && (
        <svg className="rivto-side-block-connector" aria-hidden="true" data-side-block-connector>
          <path d={position.connector} />
        </svg>
      )}
      <Component
        block={block}
        /* <NO-COMMIT>
         * Рендерер получает замену данных, привязанную к ID. Одно действие над
         * обсуждением не должно переписать его якорь, сторону или соседнюю
         * запись.
         * </NO-COMMIT> */
        update={(data) => updateSideBlockData(document, block.id, data)}
        /* <NO-COMMIT>
         * Компонент получает функцию без параметра ID. После вызова исчезает
         * запись, показанная этой оболочкой, независимо от текущего выделения
         * или позиции в списке.
         * </NO-COMMIT> */
        remove={() => deleteSideBlock(document, block.id)}
      />
      {/* <NO-COMMIT>
       * У full ширину задаёт сама страница, поэтому у него нет ручки даже при
       * сохранённом размере. У боковой карточки ручка появляется после
       * измерения оболочки.
       * </NO-COMMIT> */}
      {block.placement !== "full" && item && position && (
        <SideBlockWidthHandle
          item={item}
          placement={block.placement}
          width={position.width}
          maximumWidth={position.maximumWidth}
          updateWidth={updateWidth}
        />
      )}
    </div>
  );
}

/* <NO-COMMIT>
 * Эффект измеряет DOM после монтирования. При смене набора привязок его очистка
 * сначала возвращает исходные отступы, чтобы новая раскладка начала с
 * авторского состояния.
 * </NO-COMMIT> */
/**
 * Measures mounted anchors and keeps side components aligned as the page changes.
 *
 * Reserved space is applied to the owning row and restored on cleanup. Missing or
 * virtualized anchors leave their side content hidden until their occurrence mounts.
 *
 * @param boundary - Occurrence-local positioning container, or null before mount.
 * @param root - Current page surface, or null before attachment.
 * @param blocks - Side records in stable creation order.
 * @param layout - Optional positioning rules for each side column.
 * @param setPositions - Publishes positions for mounted anchors.
 * @returns Installs and cleans up layout observers and temporary row margins.
 */
function useSideBlockLayout(
  boundary: HTMLDivElement | null,
  root: HTMLElement | null,
  blocks: readonly SideBlockLayout[],
  layout: SideLayoutOptions | undefined,
  setPositions: (positions: Record<string, SideBlockPosition>) => void,
) {
  /* <NO-COMMIT>
   * При исчезновении последней отображаемой записи снимается прежнее наблюдение
   * и очищается таблица. Иначе вернувшийся рендерер мог бы на кадр увидеть
   * устаревшие координаты.
   * </NO-COMMIT> */
  useLayoutEffect(() => {
    if (!boundary || !root || !blocks.length) {
      setPositions(Object.create(null));
      return;
    }
    return observeSideBlockLayout(boundary, root, blocks, layout, setPositions);
  }, [boundary, root, blocks, layout, setPositions]);
}

/* <NO-COMMIT>
 * У измерителя один набор исходных стилей на срок подписки. При замене привязок
 * он сначала вернёт отступы и min-height, чтобы следующий измеритель не принял
 * чужой резерв за исходный CSS.
 * </NO-COMMIT> */
/**
 * Observes one mounted page and releases its temporary layout changes on disposal.
 *
 * @param container - Positioning boundary owned by this view.
 * @param surface - Mounted page surface whose rows serve as anchors.
 * @param blocks - Current side-block layout descriptors.
 * @param layout - Optional positioning rules for each side column.
 * @param setPositions - Publishes current mounted positions.
 * @returns Disposer for observers, event listeners, and temporary row margins.
 */
function observeSideBlockLayout(
  container: HTMLDivElement,
  surface: HTMLElement,
  blocks: readonly SideBlockLayout[],
  layout: SideLayoutOptions | undefined,
  setPositions: (positions: Record<string, SideBlockPosition>) => void,
): () => void {
  const margins: SideBlockMargins = { "margin-top": new Map(), "margin-bottom": new Map() };
  const originalMinHeight = captureInlineStyle(container.style, "min-height");
  const dom = new PanelDOM(surface);
  const anchors = new Map<string, HTMLElement>();
  let frame = 0;
  let lastPositions: Record<string, SideBlockPosition> | undefined;
  /* <NO-COMMIT>
   * Мутация текста, изменение размеров и прокрутка могут прийти за один кадр.
   * Пока кадр уже запрошен, все три события разделяют одно чтение геометрии.
   * </NO-COMMIT> */
  const schedule = () => {
    frame ||= requestAnimationFrame(measure);
  };
  const resize = new ResizeObserver(schedule);
  const observed = new Set<Element>();
  /* <NO-COMMIT>
   * Размеры, DOM-цели и границы могут изменяться независимо. Поэтому состав
   * наблюдения обновляется даже в проходе, который не дал новых координат для
   * React.
   * </NO-COMMIT> */
  /**
   * Recomputes positions and row reservations after DOM or size changes.
   *
   * @returns Updates temporary row margins and visible side-block positions.
   */
  function measure() {
    frame = 0;
    const {
      measured,
      positions: next,
      changed,
    } = measureSideBlockLayout(blocks, dom, container, margins, originalMinHeight, anchors, layout);
    observeMeasuredElements(resize, observed, container, surface, measured);
    if (!lastPositions || !samePositions(lastPositions, next)) {
      lastPositions = next;
      setPositions(next);
    }
    /* <NO-COMMIT>
     * Резерв первой строки сдвигает все строки ниже вместе с их заметками, даже
     * если те принадлежат другому слою. Повторный кадр читает новые позиции из
     * DOM.
     * </NO-COMMIT> */
    if (changed) {
      schedule();
    }
  }
  const stopEvents = observeSideBlockEvents(surface, container, schedule);
  measure();
  /* <NO-COMMIT>
   * При снятии обёртки важно отменить и ещё не начавшийся кадр. Иначе он может
   * снова записать резерв на уже восстановленную строку.
   * </NO-COMMIT> */
  return () => {
    cancelAnimationFrame(frame);
    resize.disconnect();
    stopEvents();
    restoreSideBlockMargins(margins);
    restoreInlineStyle(container.style, "min-height", originalMinHeight);
  };
}

/* <NO-COMMIT>
 * Строку можно переместить, сохранив её высоту и ширину. Тогда новое положение
 * выдаёт изменение дерева; размеры сами по себе не вызвали бы нужного
 * пересчёта.
 * </NO-COMMIT> */
/**
 * Schedules layout after page mutations, window resizing, or ancestor scrolling.
 *
 * @param surface - Mounted page whose subtree changes can move anchors.
 * @param container - Boundary containing the side cards to observe.
 * @param schedule - Callback coalescing layout work into an animation frame.
 * @returns Disposer removing the mutation observer and window listeners.
 */
function observeSideBlockEvents(
  surface: HTMLElement,
  container: HTMLElement,
  schedule: () => void,
): () => void {
  const mutation = new MutationObserver(schedule);
  /* <NO-COMMIT>
   * Удаление первой внутренней карточки меняет цель линии даже при прежнем
   * внешнем размере. Наблюдаем содержимое слоя, а атрибуты style, которые
   * записывает сама раскладка, пропускаем.
   * </NO-COMMIT> */
  mutation.observe(surface, { childList: true, characterData: true, subtree: true });
  const layer = container.lastElementChild;
  if (layer) {
    mutation.observe(layer, { childList: true, characterData: true, subtree: true });
  }
  window.addEventListener("resize", schedule);
  /* <NO-COMMIT>
   * Прокрутка вложенного контейнера может сместить якорь относительно оболочки.
   * Обработчик на окне слушает фазу перехвата, потому что scroll элемента не
   * всплывает.
   * </NO-COMMIT> */
  window.addEventListener("scroll", schedule, true);
  /* <NO-COMMIT>
   * Для снятия слушателя нужна та же фаза, что и при регистрации. Иначе
   * закрытая страница продолжала бы запрашивать кадры при прокрутке вложенных
   * панелей.
   * </NO-COMMIT> */
  return () => {
    mutation.disconnect();
    window.removeEventListener("resize", schedule);
    window.removeEventListener("scroll", schedule, true);
  };
}

/* <NO-COMMIT>
 * Возвращаются исходные единицы и приоритет каждого края, в том числе пустое
 * объявление. После снятия расширения отступ из таблицы стилей снова действует
 * сам.
 * </NO-COMMIT> */
/**
 * Restores the inline row margins saved by a side-layout occurrence.
 *
 * @param margins - Original margins for rows touched by this occurrence.
 * @returns Restores each row's previous inline value and priority.
 */
function restoreSideBlockMargins(margins: SideBlockMargins): void {
  for (const property of ["margin-top", "margin-bottom"] as const) {
    for (const [row, original] of margins[property]) {
      restoreInlineStyle(row.style, property, original);
    }
  }
}

/* <NO-COMMIT>
 * Один проход возвращает и набор DOM-целей для наблюдения, и значения для
 * отрисовки. Изменение отступов сообщается отдельно: оно может сдвинуть строки
 * лишь после чтения текущих прямоугольников.
 * </NO-COMMIT> */
/** Result of measuring one mounted side-content layer. */
interface MeasuredSideBlockLayout {
  /* <NO-COMMIT>
   * В наблюдение попадают найденные пары строки и оболочки. При уходе строки в
   * виртуализацию её прежний узел исключается из набора следующего прохода.
   * </NO-COMMIT> */
  /** Mounted anchor and component measurements. */
  readonly measured: readonly SideBlockMeasurement[];
  /* <NO-COMMIT>
   * В таблицу попадают только ID с измеренной строкой. Если якорь ушёл из DOM,
   * отсутствие позиции скроет прежнюю карточку вместо показа по старому адресу.
   * </NO-COMMIT> */
  /** Positioned component offsets. */
  readonly positions: Record<string, SideBlockPosition>;
  /* <NO-COMMIT>
   * Флаг относится к изменению CSS отступов строк. Сравнение самих координат
   * выполняется отдельно, поэтому новый путь линии не запускает лишний пересчёт
   * резервов.
   * </NO-COMMIT> */
  /** Whether updated row spacing requires another measurement. */
  readonly changed: boolean;
}

/* <NO-COMMIT>
 * Одно чтение поддерживает два разных эффекта: карточки получают позиции, а
 * контейнер — высоту для нижней зарезервированной карточки. Положение обычных
 * flow-карточек само по себе её не задаёт.
 * </NO-COMMIT> */
/**
 * Measures side blocks, applies row reservations, and retains room for overflow.
 *
 * @param blocks - Persisted layout descriptors in creation order.
 * @param dom - Panel-scoped access to mounted anchors.
 * @param container - Positioning boundary holding the side components.
 * @param margins - Original row margins retained for later restoration.
 * @param originalMinHeight - Boundary's inline minimum height before attachment.
 * @param anchors - Cached mounted anchor shells for this page occurrence.
 * @param layout - Optional positioning rules for each side column.
 * @returns Measurements and positions with a flag indicating changed row spacing.
 */
function measureSideBlockLayout(
  blocks: readonly SideBlockLayout[],
  dom: PanelDOM,
  container: HTMLElement,
  margins: SideBlockMargins,
  originalMinHeight: TrackedInlineStyle,
  anchors: Map<string, HTMLElement>,
  layout: SideLayoutOptions | undefined,
): MeasuredSideBlockLayout {
  const connectorMode = layout?.connectors ?? "first";
  const measured = measureSideBlocks(
    blocks,
    dom,
    container,
    container.getBoundingClientRect().top,
    anchors,
    connectorMode,
  );
  const { positions, changed, bottom } = positionSideBlocks(
    measured,
    margins,
    layout,
    connectorMode,
  );
  /* <NO-COMMIT>
   * Резерв последней строки должен увеличить область страницы до низа карточки,
   * даже если за ней больше нет текста. При исчезновении резерва возвращается
   * прежний min-height.
   * </NO-COMMIT> */
  if (bottom > 0) {
    setGeneratedCssPixels(container.style, "min-height", bottom, originalMinHeight);
  } else {
    restoreInlineStyle(container.style, "min-height", originalMinHeight);
  }
  return { measured, positions, changed };
}

/* <NO-COMMIT>
 * После замены первой внутренней карточки новая цель может оказаться того же
 * размера, что и прежняя. Набор сверяется по DOM-узлам, чтобы дальнейший рост
 * новой цели сдвигал линию.
 * </NO-COMMIT> */
/**
 * Updates resize observation to follow the current mounted anchors and items.
 *
 * @param observer - Observer owned by the current page occurrence.
 * @param observed - Set of elements currently observed by that observer.
 * @param container - Side-layout boundary.
 * @param surface - Page surface containing the virtual tree.
 * @param measurements - Currently mounted anchor and side-item pairs.
 * @returns Updates the observer and the set to match the mounted elements.
 */
function observeMeasuredElements(
  observer: ResizeObserver,
  observed: Set<Element>,
  container: HTMLElement,
  surface: HTMLElement,
  measurements: readonly SideBlockMeasurement[],
): void {
  const next = new Set<Element>([container, surface]);
  /* <NO-COMMIT>
   * Наблюдаем непосредственное дерево Page. Его строки могут переместиться
   * из-за переноса текста, хотя внешняя поверхность сохраняет размер, заданный
   * хостом.
   * </NO-COMMIT> */
  const tree = surface.querySelector(`:scope > .${BLOCK_EDITOR_CLASSES.tree}`);
  if (tree) {
    next.add(tree);
  }
  for (const { row, item, connectorCards } of measurements) {
    next.add(row);
    next.add(item);
    for (const card of connectorCards) {
      next.add(card);
    }
  }
  /* <NO-COMMIT>
   * Сохраняем подписки на узлы, оставшиеся в обоих наборах. Поэтому замена
   * одной карточки в длинном документе не требует заново наблюдать за всеми
   * смонтированными соседями.
   * </NO-COMMIT> */
  for (const element of observed) {
    if (!next.has(element)) {
      observer.unobserve(element);
      observed.delete(element);
    }
  }
  for (const element of next) {
    if (!observed.has(element)) {
      observed.add(element);
      observer.observe(element);
    }
  }
}

/* <NO-COMMIT>
 * В расчёт входит только пара из смонтированной строки текущей панели и
 * оболочки. Положение строки по вертикали определяет очередь при столкновениях,
 * а не очередность создания записей.
 * </NO-COMMIT> */
/**
 * Collects mounted block rows and their side components in visual order.
 *
 * @param blocks - Persisted records in stable order.
 * @param dom - Panel-scoped block lookup.
 * @param boundary - Owner of the side component elements.
 * @param origin - Boundary top in viewport pixels.
 * @param anchors - Cached anchor shells belonging to this occurrence.
 * @param connectorMode - Cards whose geometry the selected connector layout needs.
 * @returns Measurements for anchors currently mounted in this occurrence.
 */
function measureSideBlocks(
  blocks: readonly SideBlockLayout[],
  dom: PanelDOM,
  boundary: HTMLElement,
  origin: number,
  anchors: Map<string, HTMLElement>,
  connectorMode: SideLayoutConnectorMode,
): SideBlockMeasurement[] {
  resolveSideBlockAnchors(blocks, dom, anchors);
  // The side layer is the last direct child; avoid scanning the editor tree on each edit.
  const layer = boundary.lastElementChild;
  const items = new Map<string | undefined, HTMLElement>();
  /* <NO-COMMIT>
   * У слоя перебираются только непосредственные дети: вложенная заметка может
   * содержать целую Page с собственными атрибутами. Проверка класса элемента
   * использует окно его документа.
   * </NO-COMMIT> */
  for (const item of layer?.children ?? []) {
    if (item instanceof boundary.ownerDocument.defaultView!.HTMLElement) {
      items.set(item.dataset.sideBlockId, item);
    }
  }
  return blocks
    /* <NO-COMMIT>
     * Виртуализация убирает строку, тогда как боковая запись остаётся в
     * документе. Пропущенная позиция скрывает оболочку до нового монтирования
     * того же ID.
     * </NO-COMMIT> */
    .flatMap((block) => {
      const anchor = anchors.get(block.anchorId);
      const row = anchor && dom.getRow(anchor);
      const item = items.get(block.id);
      if (!row || !item) {
        return [];
      }
      const rowBounds = row.getBoundingClientRect();
      const itemBounds = item.getBoundingClientRect();
      const connectorCards = getConnectorCards(item, block.placement, connectorMode);
      return [
        {
          ...block,
          row,
          item,
          /* <NO-COMMIT>
           * Верх и низ отсчитываются от одной границы контейнера. Даже когда
           * вся страница прокручена, их разность по-прежнему даёт высоту строки
           * для выравнивания.
           * </NO-COMMIT> */
          top: rowBounds.top - origin,
          bottom: rowBounds.bottom - origin,
          height: itemBounds.height,
          rowBounds,
          itemBounds,
          connectorCards,
        },
      ];
    })
    /* <NO-COMMIT>
     * После перемещения блока именно новый экранный порядок определяет, кто в
     * столкнувшейся паре уступит вниз. Для одинакового верха сортировка
     * сохраняет исходную очерёдность.
     * </NO-COMMIT> */
    .sort((left, right) => left.top - right.top);
}

/* <NO-COMMIT>
 * При first поиск заканчивается на первой цели в порядке DOM. Для center и all
 * нужны все размеченные прямоугольники, для full и none не нужен ни один.
 * </NO-COMMIT> */
/**
 * Selects only the mounted cards whose geometry can affect the connector path.
 *
 * @param item - Side item owning the renderer's cards.
 * @param placement - Physical side or full-width placement.
 * @param mode - Connector layout selected by the extension.
 * @returns Cards to measure and resize-observe in rendered order.
 */
function getConnectorCards(
  item: HTMLElement,
  placement: SideBlockLayout["placement"],
  mode: SideLayoutConnectorMode,
): HTMLElement[] {
  if (placement === "full" || mode === "none") {
    return [];
  }
  if (mode === "first") {
    const first = item.querySelector<HTMLElement>("[data-side-block-card]");
    return first ? [first] : [];
  }
  return [...item.querySelectorAll<HTMLElement>("[data-side-block-card]")];
}

/* <NO-COMMIT>
 * Кэш сопоставляет ID с конкретным вхождением блока. Повторное монтирование
 * после виртуализации требует заново найти узел, даже если привязка в документе
 * не менялась.
 * </NO-COMMIT> */
/**
 * Reuses mounted anchors and locates any missing or replaced block shells.
 *
 * @param blocks - Side-block layouts whose anchors are needed.
 * @param dom - Panel-scoped access to mounted block shells.
 * @param anchors - Occurrence-local cache updated with current shells.
 * @returns Updates the cache without retaining detached or foreign-panel elements.
 */
function resolveSideBlockAnchors(
  blocks: readonly SideBlockLayout[],
  dom: PanelDOM,
  anchors: Map<string, HTMLElement>,
): void {
  /* <NO-COMMIT>
   * Несколько обсуждений могут ссылаться на один ID. Набор недостающих якорей
   * считает эту строку один раз, в том числе при повторном появлении после
   * прокрутки.
   * </NO-COMMIT> */
  const anchorIds = new Set(blocks.map((block) => block.anchorId));
  const missing = new Set(anchorIds);
  for (const [id, anchor] of anchors) {
    /* <NO-COMMIT>
     * У вложенной копии ID совпадает с ID оригинала. Проверка принадлежности
     * панели и вхождения в её DOM не даёт линии перескочить на копию или на уже
     * снятый узел.
     * </NO-COMMIT> */
    if (anchor.dataset.blockId === id && dom.root.contains(anchor) && isInPanel(dom.root, anchor)) {
      missing.delete(id);
    } else {
      anchors.delete(id);
    }
  }
  /* <NO-COMMIT>
   * Один отсутствующий ID ищется адресно. При нескольких пропусках достаточно
   * один раз пройти блоки панели, даже если на каждый якорь приходится по
   * нескольку веток.
   * </NO-COMMIT> */
  if (missing.size === 1) {
    const id = missing.values().next().value;
    const anchor = id ? dom.findBlock(id) : null;
    if (id && anchor) {
      anchors.set(id, anchor);
    }
  } else if (missing.size > 1) {
    for (const anchor of dom.getBlocks()) {
      const id = anchor.dataset.blockId;
      if (id && missing.has(id)) {
        anchors.set(id, anchor);
      }
    }
  }
}

/* <NO-COMMIT>
 * Сначала разводим все измеренные карточки, включая flow. После этого только
 * участники reserve запрашивают место в тексте: предыдущая flow-карточка может
 * сдвинуть следующую reserve, не имея своего отступа.
 * </NO-COMMIT> */
/**
 * Places side components without overlap and reserves row space when requested.
 *
 * @param measurements - Mounted side blocks in visual anchor order.
 * @param margins - Original row margins retained until cleanup.
 * @param layout - Optional positioning rules for each side column.
 * @param connectorMode - Resolved connector layout for every side item.
 * @returns Absolute offsets, occupied bottom edge, and whether a row margin changed.
 */
function positionSideBlocks(
  measurements: readonly SideBlockMeasurement[],
  margins: SideBlockMargins,
  layout: SideLayoutOptions | undefined,
  connectorMode: SideLayoutConnectorMode,
/* <NO-COMMIT>
 * У расчёта три потребителя: React показывает оболочки, высота обёртки
 * покрывает самый нижний резерв, а изменения отступов запускают повторное
 * чтение сдвинутых строк.
 * </NO-COMMIT> */
): { positions: Record<string, SideBlockPosition>; changed: boolean; bottom: number } {
  const positions: Record<string, SideBlockPosition> = Object.create(null);
  const requiredTop = new Map<HTMLElement, number>();
  const requiredBottom = new Map<HTMLElement, number>();
  /* <NO-COMMIT>
   * Это множество строк с измеренными карточками любого режима. Для строки,
   * которая осталась только с flow, прежний резерв нужно снять, хотя её узел
   * ещё участвует в раскладке.
   * </NO-COMMIT> */
  const mountedRows = new Set(measurements.map(({ row }) => row));
  let reservedBottom = 0;
  const tops = getSideBlockTops(measurements, layout);
  for (const {
    id,
    spacing,
    placement,
    row,
    item,
    top,
    bottom,
    height,
    rowBounds,
    itemBounds,
    connectorCards,
  } of measurements) {
    const itemTop = tops.get(id)!;
    const itemBottom = itemTop + height;
    const connector =
      placement === "full"
        ? undefined
        : getSideBlockConnectorPath({
            anchor: rowBounds,
            anchorY: (top + bottom) / 2 - itemTop,
            /* <NO-COMMIT>
             * Конец кривой задаётся относительно нового верха оболочки. После
             * устранения столкновения линия всё равно приходит в середину своей
             * строки, даже когда сама заметка сместилась далеко вниз.
             * </NO-COMMIT> */
            cards: connectorCards.map((card) => card.getBoundingClientRect()),
            item: itemBounds,
            mode: connectorMode,
            placement,
          });
    /* <NO-COMMIT>
     * Прямоугольник измерен в окне, а ширина для CSS относится к локальной
     * системе. Деление на коэффициент масштаба согласует видимый размер с
     * началом перетаскивания.
     * </NO-COMMIT> */
    const scale = (item.offsetWidth && itemBounds.width / item.offsetWidth) || 1;
    const viewportWidth =
      item.ownerDocument.defaultView?.innerWidth ?? item.ownerDocument.documentElement.clientWidth;
    /* <NO-COMMIT>
     * У сдвинутой к левому краю страницы левая заметка может уже исчерпать
     * место, пока правая ещё растёт. Предел считается от ближней к странице
     * грани каждой заметки и ограничивается допустимыми размерами.
     * </NO-COMMIT> */
    const availableWidth =
      placement === "left" ? itemBounds.right / scale : (viewportWidth - itemBounds.left) / scale;
    const maximumWidth = Math.max(
      MIN_SIDE_BLOCK_WIDTH,
      Math.min(MAX_SIDE_BLOCK_WIDTH, availableWidth),
    );
    positions[id] = {
      top: itemTop,
      connector,
      width: itemBounds.width / scale,
      maximumWidth,
    };
    /* <NO-COMMIT>
     * Для двух слоёв с выступами вниз на 120 и 80 пикселей строке хватит 120.
     * Верх считается отдельно; flow не запрашивает отступ даже у полноширинной
     * вставки.
     * </NO-COMMIT> */
    if (spacing === "reserve") {
      // Cards on the same row share the space beyond each edge.
      requiredTop.set(row, Math.max(requiredTop.get(row) ?? 0, top - itemTop));
      requiredBottom.set(row, Math.max(requiredBottom.get(row) ?? 0, itemBottom - bottom));
      reservedBottom = Math.max(reservedBottom, itemBottom);
    }
  }
  const topChanged = applySideBlockMargins(
    "margin-top",
    requiredTop,
    margins["margin-top"],
    mountedRows,
  );
  const bottomChanged = applySideBlockMargins(
    "margin-bottom",
    requiredBottom,
    margins["margin-bottom"],
    mountedRows,
  );
  return { positions, changed: topChanged || bottomChanged, bottom: reservedBottom };
}

/* <NO-COMMIT>
 * Для каждого края сохраняется свой исходный отступ. Если комментарий с
 * привязкой к верху растёт вниз, увеличится резерв снизу, а оформление верхнего
 * края можно оставить автору.
 * </NO-COMMIT> */
/**
 * Applies reserved space while retaining and restoring each row's original margin.
 *
 * @param property - CSS margin property for the edge being reserved.
 * @param required - Extra margin needed for each reserved side item.
 * @param margins - Original row margins retained by the active layout.
 * @param mountedRows - Rows whose side items remain mounted.
 * @returns Whether any inline row margin changed.
 */
function applySideBlockMargins(
  property: keyof SideBlockMargins,
  required: Map<HTMLElement, number>,
  margins: Map<HTMLElement, OriginalMargin>,
  mountedRows: Set<HTMLElement>,
): boolean {
  let changed = false;
  /* <NO-COMMIT>
   * После удаления последней ветки у строки уже нет нового запроса. Объединение
   * с прежними строками позволяет снять оставшийся отступ в том же проходе.
   * </NO-COMMIT> */
  for (const row of new Set([...margins.keys(), ...required.keys()])) {
    let original = margins.get(row);
    if (!original) {
      /* <NO-COMMIT>
       * Прибавляем резерв к вычисленному отступу до первой правки, даже если
       * тот пришёл из темы. Авторское объявление хранится отдельно, чтобы после
       * освобождения можно было вернуть и единицы, и приоритет.
       * </NO-COMMIT> */
      original = {
        ...captureInlineStyle(row.style, property),
        computed: parseFloat(getComputedStyle(row).getPropertyValue(property)) || 0,
      };
      margins.set(row, original);
    }
    const margin = required.get(row) ?? 0;
    if (margin > 0) {
      const value = original.computed + margin;
      if (setGeneratedCssPixels(row.style, property, value, original)) {
        changed = true;
      }
    } else if (restoreInlineStyle(row.style, property, original)) {
      changed = true;
    }
    /* <NO-COMMIT>
     * Строка может ещё существовать в DOM, но потерять все измеренные карточки.
     * После восстановления отступа убираем её из карты и не удерживаем при
     * следующей виртуализации.
     * </NO-COMMIT> */
    if (!mountedRows.has(row)) {
      margins.delete(row);
    }
  }
  return changed;
}

/* <NO-COMMIT>
 * Одного числа карточек мало: одну из них могли заменить другой или передвинуть
 * при прокрутке. Позиции сопоставляются по ID до отправки обновления в React.
 * </NO-COMMIT> */
/**
 * Compares offsets to avoid rendering again after an unchanged measurement.
 *
 * @param left - Previously published positions.
 * @param right - Newly measured positions.
 * @returns Whether every ID has the same geometry and connector path.
 */
function samePositions(
  left: Record<string, SideBlockPosition>,
  right: Record<string, SideBlockPosition>,
): boolean {
  const keys = Object.keys(left);
  return (
    keys.length === Object.keys(right).length &&
    keys.every(
      /* <NO-COMMIT>
       * Первая цель линии может смениться при том же верхе оболочки, а при
       * изменении окна может уменьшиться только доступная ширина. Оба изменения
       * должны дойти до уже смонтированной карточки.
       * </NO-COMMIT> */
      (id) =>
        left[id]?.top === right[id]?.top &&
        left[id]?.connector === right[id]?.connector &&
        left[id]?.width === right[id]?.width &&
        left[id]?.maximumWidth === right[id]?.maximumWidth,
    )
  );
}
