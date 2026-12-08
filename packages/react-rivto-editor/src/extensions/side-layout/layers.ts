/* <NO-COMMIT>
 * Сторона берётся из привязки в документе. Имена слоёв нужны только при расчёте
 * столкновений и не добавляют новых колонок в представление.
 * </NO-COMMIT> */
import type { SideBlockPlacement } from "../side-blocks/side-blocks-store";

/* <NO-COMMIT>
 * Для типов без явных слоёв используется один общий ключ. Это undefined,
 * поэтому даже строковое имя «undefined» задаёт отдельный слой.
 * </NO-COMMIT> */
/** Implicit layer shared by items without an explicit assignment. */
const DEFAULT_LAYERS = [undefined] as const;

/* <NO-COMMIT>
 * Расчёту достаточно высоты оболочки и выбранных слоёв. Исходный верх передаёт
 * вызывающая раскладка, поэтому можно использовать как центр строки, так и её
 * край.
 * </NO-COMMIT> */
/** Inputs needed to reserve space in a layer. */
export interface LayeredSideBlock {
  /* <NO-COMMIT>
   * Один ID получает одну верхнюю координату независимо от числа слоёв. В DOM
   * достаточно одной оболочки для карточки, участвующей сразу в двух слоях.
   * </NO-COMMIT> */
  /** Stable item ID used in the resulting position map. */
  readonly id: string;
  /* <NO-COMMIT>
   * По разные стороны страницы две боковые карточки могут занять одну высоту
   * даже в общем слое. Полноширинная вставка пересекает обе стороны.
   * </NO-COMMIT> */
  /** Physical side, or full width across both sides. */
  readonly placement: SideBlockPlacement;
  /* <NO-COMMIT>
   * У соседей учитывается вся высота оболочки, включая ответы и элементы
   * управления. Следующая карточка того же слоя начнётся ниже её низа с
   * заданным зазором, если иначе они столкнутся.
   * </NO-COMMIT> */
  /** Item height in CSS pixels. */
  readonly height: number;
  /* <NO-COMMIT>
   * Общего имени достаточно, чтобы карточки одной стороны разошлись. Когда
   * имена не пересекаются, комментарий и заметка могут закрыть друг друга у
   * одного якоря.
   * </NO-COMMIT> */
  /** Nonempty list of host-defined layers, or undefined for the implicit layer. */
  readonly layers?: readonly string[];
}

/* <NO-COMMIT>
 * Каждый слой помнит три нижние границы. Максимум по слоям карточки даёт
 * наименьший сдвиг вниз, который одновременно освобождает место во всех них.
 * </NO-COMMIT> */
/**
 * Places each item below the occupied bounds of every layer it shares.
 *
 * A full-width item collides with all placements in its layers. An item on
 * either side collides with full-width items and items on that same side.
 *
 * @param items - Items in visual anchor order, with stable order at equal positions.
 * @param preferredTop - Reads each item's desired top before collision handling.
 * @param gap - Minimum separation in CSS pixels between colliding items.
 * @returns One top offset per item, in the same order as the input.
 */
export function getLayeredSideBlockTops<T extends LayeredSideBlock>(
  items: readonly T[],
  preferredTop: (item: T) => number,
  gap: number,
): Map<string, number> {
  const bottoms = new Map<string | undefined, Partial<Record<SideBlockPlacement, number>>>();
  const tops = new Map<string, number>();
  for (const item of items) {
    const layers = item.layers ?? DEFAULT_LAYERS;
    let top = preferredTop(item);
    for (const layer of layers) {
      const occupied = bottoms.get(layer);
      if (!occupied) {
        continue;
      }
      /* <NO-COMMIT>
       * Полноширинная вставка встаёт под более высокой из двух сторон своего
       * слоя. Даже высокая карточка из постороннего слоя не опустит её
       * напрямую.
       * </NO-COMMIT> */
      if (item.placement === "full") {
        top = Math.max(
          top,
          (occupied.left ?? -Infinity) + gap,
          (occupied.right ?? -Infinity) + gap,
        );
      }
      /* <NO-COMMIT>
       * Предыдущая полноширинная вставка преграждает путь и левой, и правой
       * карточке в том же слое. У отсутствующей границы нет даже зазора,
       * поэтому верх первой карточки может быть отрицательным.
       * </NO-COMMIT> */
      top = Math.max(
        top,
        (occupied.full ?? -Infinity) + gap,
        (occupied[item.placement] ?? -Infinity) + gap,
      );
    }
    /* <NO-COMMIT>
     * Записываем низ лишь после выбора общего верха. Так комментарий может
     * оттеснить карточку двух слоёв, а та своим новым положением сдвинет
     * заметку в другом слое.
     * </NO-COMMIT> */
    for (const layer of layers) {
      const occupied = bottoms.get(layer) ?? {};
      occupied[item.placement] = top + item.height;
      bottoms.set(layer, occupied);
    }
    tops.set(item.id, top);
  }
  return tops;
}
