/* <NO-COMMIT>
 * Высоты строк и карточек уже измерены на странице. По этим числам можно
 * развести карточки и провести линии, не меняя DOM в ходе расчёта.
 * </NO-COMMIT> */
import type { SideBlockPlacement } from "../side-blocks/side-blocks-store";
import { getLayeredSideBlockTops, type LayeredSideBlock } from "./layers";

/* <NO-COMMIT>
 * Зазор в 8 CSS-пикселей отсчитывается от низа предыдущей карточки. У первой
 * карточки нет предшественника, поэтому она может начать точно у якоря.
 * </NO-COMMIT> */
const SIDE_BLOCK_GAP = 8;

/* <NO-COMMIT>
 * У заметки с несколькими внутренними карточками режим выбирает цель линии:
 * первую карточку, каждую по отдельности или середину всей группы. В режиме
 * none связь с якорем сохраняется без линии.
 * </NO-COMMIT> */
/** Connector presentation shared by every non-full-width side item. */
export type SideLayoutConnectorMode = "all" | "none" | "first" | "center";

/* <NO-COMMIT>
 * На одной стороне можно центрировать отдельные заметки и делить сдвиг между
 * соседями, а на другой привязывать обсуждения к верху и сдвигать только вниз.
 * </NO-COMMIT> */
/** Layout policies for one independent side-block column. */
export interface SideLayoutColumnOptions {
  /* <NO-COMMIT>
   * Привязка задаёт желаемое положение до столкновений. У отдельной ветки с
   * привязкой к верху новые ответы растут вниз; при центровке рост меняет и
   * верхнюю границу.
   * </NO-COMMIT> */
  /** Alignment of an isolated item to its anchor row. */
  readonly alignment?: "center" | "top";
  /* <NO-COMMIT>
   * Ноль прижимает ближнюю грань карточки к краю страницы. При отрицательном
   * расстоянии эта грань заходит на страницу независимо от того, с какой
   * стороны стоит карточка.
   * </NO-COMMIT> */
  /** Signed CSS pixel distance from the editor edge to the nearest side-block edge. */
  readonly offset?: number;
  /* <NO-COMMIT>
   * В режиме down уступает следующая карточка. В режиме uniform первая тоже
   * может подняться выше якоря, но только когда среди измеренных карточек нет
   * явных слоёв.
   * </NO-COMMIT> */
  /** Direction in which overlapping items are displaced. */
  readonly overlap?: "down" | "uniform";
}

/* <NO-COMMIT>
 * У страницы один способ соединять карточки с якорями. Параметры движения при
 * столкновении и привязки к краю задаются для каждой стороны отдельно.
 * </NO-COMMIT> */
/** Optional policies for side-block columns and individual renderer types. */
export type SideLayoutOptions = {
  /* <NO-COMMIT>
   * По умолчанию линия идёт к первой смонтированной внутренней карточке. После
   * её удаления целью становится следующая в порядке DOM.
   * </NO-COMMIT> */
  /** Connector layout for side items; defaults to the first mounted card. */
  readonly connectors?: SideLayoutConnectorMode;
  /* <NO-COMMIT>
   * Параметры относятся к физическому левому краю страницы, в том числе при
   * направлении текста справа налево.
   * </NO-COMMIT> */
  /** Policies for left-side items. */
  readonly left?: SideLayoutColumnOptions;
  /* <NO-COMMIT>
   * Если справа задан down, равномерное распределение смещения слева само по
   * себе не поднимает правые карточки.
   * </NO-COMMIT> */
  /** Policies for right-side items. */
  readonly right?: SideLayoutColumnOptions;
};

/* <NO-COMMIT>
 * Фабрика проверяет стороны по отдельности и указывает сторону ошибки ещё до
 * установки расширения. Ноль и сдвиг внутрь допустимы; NaN и бесконечность
 * нельзя превратить в расстояние для CSS.
 * </NO-COMMIT> */
/**
 * Validates host layout options when the extension is created.
 *
 * @param options - Optional layout configuration owned by the host.
 * @returns Completes validation without changing the configuration.
 * @throws If a side offset is not finite.
 */
export function assertSideLayoutOptions(options: SideLayoutOptions = {}): void {
  for (const placement of ["left", "right"] as const) {
    const column = options[placement];
    if (column?.offset !== undefined && !Number.isFinite(column.offset)) {
      throw new TypeError(`${placement} offset must be a finite number of CSS pixels`);
    }
  }
}

/* <NO-COMMIT>
 * Явный ноль типа отменяет даже ненулевой отступ стороны. Когда оба значения
 * отсутствуют, компонент опускает переменную стиля, и зазор определяет тема.
 * </NO-COMMIT> */
/**
 * Resolves the distance between a side card's inner edge and the editor.
 *
 * A type override takes precedence over its physical side's setting.
 *
 * @param placement - Card's physical placement.
 * @param offset - Card type's optional distance override in CSS pixels.
 * @param options - Host presentation settings.
 * @returns Signed distance in CSS pixels, or undefined for full-width items
 * and unconfigured distances that use the CSS default.
 */
export function getSideBlockOffset(
  placement: SideBlockPlacement,
  offset: number | undefined,
  options?: SideLayoutOptions,
): number | undefined {
  /* <NO-COMMIT>
   * У полноширинной вставки обе грани уже заданы шириной страницы. Отступ типа
   * или стороны не должен сдвигать её за противоположный край.
   * </NO-COMMIT> */
  if (placement === "full") {
    return undefined;
  }
  return offset ?? options?.[placement]?.offset;
}

/* <NO-COMMIT>
 * Достаточно четырёх экранных координат: из них получаются центр по высоте и
 * обращённый к странице край даже у прямоугольников разного размера.
 * </NO-COMMIT> */
/** Viewport coordinates needed to calculate connector endpoints. */
type SideBlockConnectorBounds = Pick<DOMRectReadOnly, "bottom" | "left" | "right" | "top">;

/* <NO-COMMIT>
 * Границы элементов сняты в системе координат окна. Только высота конца линии
 * уже отсчитана от будущего верха оболочки после разведения карточек.
 * </NO-COMMIT> */
/** Inputs for one side item's connector path. */
interface SideBlockConnectorPathInput {
  /* <NO-COMMIT>
   * Это границы строки текста, а не всей страницы. У вложенного или короткого
   * блока конец кривой должен следовать за его собственной гранью при
   * перемещении.
   * </NO-COMMIT> */
  /** Anchor row bounds from the current layout pass. */
  readonly anchor: SideBlockConnectorBounds;
  /* <NO-COMMIT>
   * Границы передаются в порядке DOM. Поэтому первая цель может смениться при
   * удалении карточки, даже если у самой заметки сохранился прежний ID.
   * </NO-COMMIT> */
  /** Measured card bounds in rendered order. */
  readonly cards: readonly SideBlockConnectorBounds[];
  /* <NO-COMMIT>
   * Верх и левый край оболочки служат началом координат пути, даже когда сама
   * оболочка стоит далеко от начала окна.
   * </NO-COMMIT> */
  /** Side item bounds from the current layout pass. */
  readonly item: SideBlockConnectorBounds;
  /* <NO-COMMIT>
   * Все кривые заметки сходятся на одной высоте строки. После сдвига заметки
   * вниз эта точка может оказаться выше её локального нуля.
   * </NO-COMMIT> */
  /** Anchor row center in item-local coordinates. */
  readonly anchorY: number;
  /* <NO-COMMIT>
   * В режиме none геометрию можно пропустить и при непустом списке целей.
   * Отсутствие пути даёт оболочке основание убрать сам SVG.
   * </NO-COMMIT> */
  /** Selected connector layout. */
  readonly mode: SideLayoutConnectorMode;
  /* <NO-COMMIT>
   * У левой заметки линия выходит справа к левому краю строки, у правой — слева
   * к правому. Направление письма не меняет ни одну из этих пар.
   * </NO-COMMIT> */
  /** Physical side occupied by the item. */
  readonly placement: "left" | "right";
}

/* <NO-COMMIT>
 * Вычитание координат оболочки переводит точки из окна в её SVG. Общая
 * прокрутка строки и карточки поэтому не добавляет сдвиг к пути внутри
 * карточки.
 * </NO-COMMIT> */
/**
 * Builds connector curves from selected card geometry to the anchor row.
 *
 * Non-disabled modes fall back to the item bounds when a lightweight renderer
 * has no cards. Center mode uses the union's page-facing edge and outer vertical
 * midpoint, while all mode retains one curve per card.
 *
 * @param input - Current item, card, and anchor geometry.
 * @param input.anchor - Anchor row bounds from the current layout pass.
 * @param input.anchorY - Anchor row center in item-local coordinates.
 * @param input.cards - Measured card bounds in rendered order.
 * @param input.item - Side item bounds from the current layout pass.
 * @param input.mode - Connector layout selected by the extension.
 * @param input.placement - Physical side occupied by the item.
 * @returns One SVG path containing the selected curves, or undefined when disabled.
 */
export function getSideBlockConnectorPath({
  anchor,
  anchorY,
  cards,
  item,
  mode,
  placement,
}: SideBlockConnectorPathInput): string | undefined {
  if (mode === "none") {
    return undefined;
  }
  /* <NO-COMMIT>
   * У пользовательского рендерера может не быть размеченных внутренних
   * карточек. Тогда для любого включённого режима единственной целью становится
   * внешняя оболочка.
   * </NO-COMMIT> */
  const targets = cards.length ? cards : [item];
  let selected = targets;
  /* <NO-COMMIT>
   * Для center берётся середина между самым верхним и самым нижним краями. При
   * разных высотах это даёт иную точку, чем среднее центров отдельных карточек.
   * </NO-COMMIT> */
  if (mode === "center") {
    selected = [getBoundsUnion(targets)];
  } else if (mode === "first") {
    selected = [targets[0]!];
  }
  const endX = (placement === "left" ? anchor.left : anchor.right) - item.left;
  return selected
    /* <NO-COMMIT>
     * Для каждой цели начинается отдельный отрезок пути командой M. Так две
     * кривые доходят до одного якоря, а между карточками не появляется лишняя
     * соединительная линия.
     * </NO-COMMIT> */
    .map((bounds) => {
      const startX = (placement === "left" ? bounds.right : bounds.left) - item.left;
      const startY = (bounds.top + bounds.bottom) / 2 - item.top;
      const middleX = (startX + endX) / 2;
      return `M ${startX} ${startY} C ${middleX} ${startY}, ${middleX} ${anchorY}, ${endX} ${anchorY}`;
    })
    .join(" ");
}

/* <NO-COMMIT>
 * У выступающей в сторону карточки и у самой нижней могут быть разные ID.
 * Минимумы и максимумы по каждой оси сохраняют оба выступа в общей границе
 * группы.
 * </NO-COMMIT> */
/**
 * Encloses every supplied rectangle without depending on equal card sizes.
 *
 * @param bounds - Non-empty card or item bounds.
 * @returns The smallest axis-aligned rectangle containing every input.
 */
function getBoundsUnion(bounds: readonly SideBlockConnectorBounds[]): SideBlockConnectorBounds {
  let { bottom, left, right, top } = bounds[0]!;
  for (let index = 1; index < bounds.length; index += 1) {
    const current = bounds[index]!;
    bottom = Math.max(bottom, current.bottom);
    left = Math.min(left, current.left);
    right = Math.max(right, current.right);
    top = Math.min(top, current.top);
  }
  return { bottom, left, right, top };
}

/* <NO-COMMIT>
 * К карточке добавляются границы именно её строки, чтобы одинаковые по высоте
 * оболочки можно было выровнять по разным якорям до проверки столкновений.
 * </NO-COMMIT> */
/** Geometry needed to place one item relative to its anchor row. */
interface SideBlockLayoutItem extends LayeredSideBlock {
  /* <NO-COMMIT>
   * Явная центровка типа действует даже у стороны с привязкой к верху. Это
   * позволяет соседствовать на одной стороне заметке и обсуждению с разными
   * точками привязки.
   * </NO-COMMIT> */
  /** Optional alignment overriding the column default. */
  readonly alignment?: SideLayoutColumnOptions["alignment"];
  /* <NO-COMMIT>
   * Для top исходной координатой служит верх строки. Высота обсуждения не
   * входит в это значение, поэтому очередной ответ у одиночной ветки не
   * поднимает её начало.
   * </NO-COMMIT> */
  /** Anchor row's top offset. */
  readonly top: number;
  /* <NO-COMMIT>
   * Для full отсчёт начинается под строкой, для боковой заметки те же границы
   * задают середину строки. Из-за столкновения итоговый верх может оказаться
   * ниже.
   * </NO-COMMIT> */
  /** Anchor row's bottom offset. */
  readonly bottom: number;
}

/* <NO-COMMIT>
 * Внутри конфликтующей группы карточки идут вплотную с положенным зазором.
 * Общий сдвиг привязывает всю такую последовательность к её исходным целям.
 * </NO-COMMIT> */
/** Contiguous items sharing one offset in the uniform layout. */
interface UniformGroup {
  /* <NO-COMMIT>
   * Начало диапазона сохраняется при слиянии групп. Если оно равно нулю, группе
   * первой встретится ограничение от предшествующей полноширинной вставки.
   * </NO-COMMIT> */
  /** First item index included by the group. */
  readonly start: number;
  /* <NO-COMMIT>
   * Граница указывает сразу за последней карточкой. Это позволяет взять вес
   * группы разностью индексов, даже если она появилась после нескольких
   * слияний.
   * </NO-COMMIT> */
  /** Index after the last item included by the group. */
  readonly end: number;
  /* <NO-COMMIT>
   * Группа из трёх карточек должна учитывать все три цели с равным весом. Сумма
   * и число элементов сохраняют этот вес и после объединения уже усреднённых
   * групп.
   * </NO-COMMIT> */
  /** Sum of transformed ideal tops used to center the group. */
  readonly idealOffsetTotal: number;
  /* <NO-COMMIT>
   * Это сдвиг относительно накопленных высот. Первая группа после полноширинной
   * вставки иногда должна опуститься ниже, чем подсказывает одно только
   * среднее.
   * </NO-COMMIT> */
  /** Shared transformed top after collision resolution. */
  readonly offset: number;
}

/* <NO-COMMIT>
 * Результат адресуется по ID, поскольку порядок размещения задают измеренные
 * строки: после переноса якоря порядок в документе и порядок на экране могут
 * различаться.
 * </NO-COMMIT> */
/**
 * Places side items in visual anchor order without overlapping their columns.
 *
 * Left and right columns are independent except for full-width items. With
 * downward collision handling, items only displace one another in shared layers.
 * A full-width item follows its anchor row and earlier items in its layers,
 * then prevents later items in those layers from crossing it. Uniform layouts
 * use one shared layer and retain their existing full-width barriers. Explicit
 * layers use downward collision handling even when the host defaults to uniform.
 *
 * @param items - Items sorted by visual anchor row and stable record order.
 * @param layout - Per-column alignment and collision policies.
 * @returns Top offsets keyed by stable item identity.
 */
export function getSideBlockTops(
  items: readonly SideBlockLayoutItem[],
  layout: SideLayoutOptions = {},
): Map<string, number> {
  const uniform = layout.left?.overlap === "uniform" || layout.right?.overlap === "uniform";
  /* <NO-COMMIT>
   * Достаточно одной видимой карточки с явными слоями, чтобы обе стороны
   * перешли на расчёт вниз. Иначе uniform мог бы дать карточке две разные
   * позиции относительно соседей в двух слоях.
   * </NO-COMMIT> */
  if (!uniform || items.some((item) => item.layers !== undefined)) {
    return getLayeredSideBlockTops(
      items,
      /* <NO-COMMIT>
       * Даже при общем порядке обхода левая и правая карточки с одним якорем
       * могут занять одну высоту. Полноширинная начинает под якорем и проверяет
       * занятое место с обеих сторон.
       * </NO-COMMIT> */
      (item) => {
        if (item.placement === "full") {
          return item.bottom;
        }
        return getIdealTop(item, layout[item.placement]?.alignment === "top");
      },
      SIDE_BLOCK_GAP,
    );
  }
  const tops = new Map<string, number>();
  let segment: SideBlockLayoutItem[] = [];
  let barrierBottom: number | undefined;
  /* <NO-COMMIT>
   * Сначала заканчиваем обе стороны, затем ставим вставку ниже более высокой из
   * них с зазором. Низ вставки становится общей границей для следующих левых и
   * правых карточек.
   * </NO-COMMIT> */
  for (const item of items) {
    if (item.placement !== "full") {
      segment.push(item);
      continue;
    }
    barrierBottom = placeSegment(segment, layout.left, layout.right, barrierBottom, tops);
    const afterPrior = barrierBottom === undefined ? -Infinity : barrierBottom + SIDE_BLOCK_GAP;
    const top = Math.max(item.bottom, afterPrior);
    tops.set(item.id, top);
    barrierBottom = top + item.height;
    segment = [];
  }
  /* <NO-COMMIT>
   * После последней полноширинной вставки тоже могут остаться карточки. Если
   * вставок вообще нет, этот вызов размещает сразу всю страницу.
   * </NO-COMMIT> */
  placeSegment(segment, layout.left, layout.right, barrierBottom, tops);
  return tops;
}

/* <NO-COMMIT>
 * Пока не встретилась полноширинная вставка, у сторон независимые соседи.
 * Максимальный низ обеих сторон нужен только на границе такого участка.
 * </NO-COMMIT> */
/**
 * Places the independent columns between two consecutive full-width barriers.
 *
 * @param items - Non-full items in stable visual order.
 * @param leftOptions - Optional policies for the left column.
 * @param rightOptions - Optional policies for the right column.
 * @param barrierBottom - Bottom of the preceding full-width item, if any.
 * @param tops - Result map updated with each placed item.
 * @returns Greatest occupied bottom, or the prior barrier when the segment is empty.
 */
function placeSegment(
  items: readonly SideBlockLayoutItem[],
  leftOptions: SideLayoutColumnOptions | undefined,
  rightOptions: SideLayoutColumnOptions | undefined,
  barrierBottom: number | undefined,
  tops: Map<string, number>,
): number | undefined {
  const minimumTop = barrierBottom === undefined ? undefined : barrierBottom + SIDE_BLOCK_GAP;
  /* <NO-COMMIT>
   * Первая левая карточка может подняться при равномерном распределении. Нижняя
   * граница предшествующей вставки ограничивает этот подъём.
   * </NO-COMMIT> */
  const leftBottom = placeColumn(
    /* <NO-COMMIT>
     * Отбор по стороне сохраняет порядок якорей. В итоге сдвинутая вниз левая
     * карточка остаётся после предыдущей левой, даже если между ними шла
     * правая.
     * </NO-COMMIT> */
    items.filter((item) => item.placement === "left"),
    leftOptions,
    minimumTop,
    tops,
  );
  /* <NO-COMMIT>
   * Высокая левая заметка не отодвигает правую на том же участке. Обе стороны
   * учитывают только общий минимум от предшествующей полноширинной вставки.
   * </NO-COMMIT> */
  const rightBottom = placeColumn(
    /* <NO-COMMIT>
     * Правые карточки получают в качестве соседей только правые. Высота левой
     * карточки попадёт в их ограничения лишь через следующую полноширинную
     * вставку.
     * </NO-COMMIT> */
    items.filter((item) => item.placement === "right"),
    rightOptions,
    minimumTop,
    tops,
  );
  /* <NO-COMMIT>
   * Если обе стороны пусты, прежняя граница сохраняется. Это оставляет зазор
   * даже между двумя полноширинными вставками подряд.
   * </NO-COMMIT> */
  const bottoms = [barrierBottom, leftBottom, rightBottom].filter(
    /* <NO-COMMIT>
     * Низ в координате ноль — занятая граница, от которой тоже отсчитывается
     * зазор. Поэтому здесь исключается только отсутствие координаты.
     * </NO-COMMIT> */
    (bottom): bottom is number => bottom !== undefined,
  );
  return bottoms.length ? Math.max(...bottoms) : undefined;
}

/* <NO-COMMIT>
 * Пустая сторона не задаёт фиктивную границу в нуле. На непустой стороне выбор
 * стратегии относится только к текущему участку между вставками.
 * </NO-COMMIT> */
/**
 * Places one column with its selected collision policy.
 *
 * @param items - Column items in stable visual order.
 * @param options - Optional alignment and collision policies.
 * @param minimumTop - Top boundary imposed by a preceding full-width item.
 * @param tops - Result map updated with placed offsets.
 * @returns Bottom of the last item, or undefined for an empty column.
 */
function placeColumn(
  items: readonly SideBlockLayoutItem[],
  options: SideLayoutColumnOptions | undefined,
  minimumTop: number | undefined,
  tops: Map<string, number>,
): number | undefined {
  if (!items.length) {
    return undefined;
  }
  if (options?.overlap === "uniform") {
    return placeUniformColumn(items, options.alignment === "top", minimumTop, tops);
  }
  let bottom: number | undefined;
  for (const item of items) {
    /* <NO-COMMIT>
     * В режиме down максимум выбирается из привязки, низа предыдущей карточки с
     * зазором и границы участка. Отдельная карточка без этих препятствий
     * остаётся у своего якоря.
     * </NO-COMMIT> */
    const afterPrior = bottom === undefined ? -Infinity : bottom + SIDE_BLOCK_GAP;
    const top = Math.max(
      getIdealTop(item, options?.alignment === "top"),
      minimumTop ?? -Infinity,
      afterPrior,
    );
    tops.set(item.id, top);
    bottom = top + item.height;
  }
  return bottom;
}

/* <NO-COMMIT>
 * При конфликте двух соседей первый может подняться, а второй опуститься на
 * такую же величину. Далёкая третья карточка сохраняет свою позицию, пока зазор
 * до неё достаточен.
 * </NO-COMMIT> */
/**
 * Places a column by pooling overlapping neighbors around their ideal tops.
 *
 * The transformed offsets form a monotonic sequence, so merging adjacent
 * conflicting groups visits and removes each group at most once.
 *
 * @param items - Column items in stable visual order.
 * @param alignToTop - Whether the column defaults to the anchor top instead of its center.
 * @param minimumTop - Top boundary imposed by a preceding full-width item.
 * @param tops - Result map updated with placed offsets.
 * @returns Bottom of the final item.
 */
function placeUniformColumn(
  items: readonly SideBlockLayoutItem[],
  alignToTop: boolean,
  minimumTop: number | undefined,
  tops: Map<string, number>,
): number {
  const prefixes: number[] = [];
  const groups: UniformGroup[] = [];
  let prefix = 0;
  for (let index = 0; index < items.length; index += 1) {
    prefixes.push(prefix);
    /* <NO-COMMIT>
     * Префикс равен сумме высот и зазоров перед карточкой. После его вычитания
     * пересечение соседей обнаруживается простым сравнением двух чисел.
     * </NO-COMMIT> */
    const idealOffset = getIdealTop(items[index]!, alignToTop) - prefix;
    groups.push(createUniformGroup(index, index + 1, idealOffset, minimumTop));
    /* <NO-COMMIT>
     * Объединение последних соседей может открыть конфликт с предыдущей
     * группой. Цикл учитывает всю цепочку без рекурсии даже при тысячах
     * совпадающих якорей.
     * </NO-COMMIT> */
    while (groups.length > 1 && groups.at(-2)!.offset > groups.at(-1)!.offset) {
      const current = groups.pop()!;
      const previous = groups.pop()!;
      groups.push(
        createUniformGroup(
          previous.start,
          current.end,
          previous.idealOffsetTotal + current.idealOffsetTotal,
          minimumTop,
        ),
      );
    }
    prefix += items[index]!.height + SIDE_BLOCK_GAP;
  }
  /* <NO-COMMIT>
   * Прибавляем сдвиг к собственному префиксу каждой карточки. Так карточки
   * разной высоты сохраняют одинаковый зазор, а дробные смещения сохраняются
   * без округления.
   * </NO-COMMIT> */
  for (const group of groups) {
    for (let index = group.start; index < group.end; index += 1) {
      tops.set(items[index]!.id, prefixes[index]! + group.offset);
    }
  }
  const last = items.length - 1;
  return tops.get(items[last]!.id)! + items[last]!.height;
}

/* <NO-COMMIT>
 * Сумма делится на число карточек, в том числе после повторного слияния групп.
 * Ограниченная предыдущей вставкой первая группа может потребовать слияния со
 * следующей, поэтому граница применяется уже здесь.
 * </NO-COMMIT> */
/**
 * Creates one pooled group and applies a preceding barrier to its first group.
 *
 * @param start - First included item index.
 * @param end - Index after the last included item.
 * @param idealOffsetTotal - Sum of transformed ideal offsets in the group.
 * @param minimumTop - Boundary applying when the group contains the first item.
 * @returns Group with its centered, boundary-constrained shared offset.
 */
function createUniformGroup(
  start: number,
  end: number,
  idealOffsetTotal: number,
  minimumTop: number | undefined,
): UniformGroup {
  let offset = idealOffsetTotal / (end - start);
  if (start === 0 && minimumTop !== undefined) {
    offset = Math.max(offset, minimumTop);
  }
  return { start, end, idealOffsetTotal, offset };
}

/* <NO-COMMIT>
 * При центровке карточка высотой 60 у строки высотой 20 выступает на 20
 * пикселей с каждого края. Такой верх может быть отрицательным; ограничение
 * появится лишь при наличии препятствия.
 * </NO-COMMIT> */
/**
 * Calculates an item's unconstrained top from its anchor row and alignment.
 *
 * @param item - Anchor bounds and outer item height.
 * @param alignToTop - Whether to use row-top alignment when the item has no override.
 * @returns Ideal top before collision resolution.
 */
function getIdealTop(item: SideBlockLayoutItem, alignToTop: boolean): number {
  if ((item.alignment ?? (alignToTop ? "top" : "center")) === "top") {
    return item.top;
  }
  return (item.top + item.bottom - item.height) / 2;
}
