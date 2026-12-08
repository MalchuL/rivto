import type { ComponentType } from "react";
import type { SideBlock } from "../side-blocks/side-blocks-store";
import type { SideLayoutColumnOptions } from "./geometry";

/* <NO-COMMIT>
 * Оболочка связывает операции с ID записи до передачи в компонент. Один и тот
 * же пользовательский компонент можно вывести и у строки Page, и в списке на
 * холсте.
 * </NO-COMMIT> */
/** Props received by a registered lightweight side-block component. */
export interface SideBlockRendererProps {
  /* <NO-COMMIT>
   * Снимок отделён от документа. Рендерер читает из него ID и данные; изменение
   * локального объекта не является операцией над сохранённой веткой.
   * </NO-COMMIT> */
  /** Detached, current side-block record. */
  readonly block: SideBlock;
  /* <NO-COMMIT>
   * Переданное значение заменяет data целиком. Если карточку успели удалить,
   * например из другой панели, результат false позволяет распознать отсутствие
   * записи.
   * </NO-COMMIT> */
  /**
   * Replaces the block's portable renderer data through document history.
   *
   * @param data - New portable value for the renderer.
   * @returns Whether the side block still existed.
   * @throws If the data cannot be stored in the document.
   */
  readonly update: (data: unknown) => boolean;
  /* <NO-COMMIT>
   * Удаление относится к конкретной записи и её ширине. Дополнительными данными
   * типа, например словарём ответов, распоряжается сам поставщик компонента.
   * </NO-COMMIT> */
  /**
   * Deletes this side block through document history.
   *
   * @returns Whether the record was removed.
   */
  readonly remove: () => boolean;
}

/* <NO-COMMIT>
 * Одна регистрация одновременно задаёт компонент и геометрию для уже
 * сохранённых карточек типа. После снятия исчезает их представление, а привязки
 * остаются в документе.
 * </NO-COMMIT> */
/** React renderer and presentation registered together for one persisted side-block type. */
export interface SideBlockRegistration {
  /* <NO-COMMIT>
   * Имя совпадает с сохранённым type буквально. Поэтому документ с пока
   * неизвестным типом можно открыть раньше, чем расширение зарегистрирует этот
   * ключ.
   * </NO-COMMIT> */
  /** Nonblank persisted type resolved by the side-block surface. */
  readonly type: string;
  /* <NO-COMMIT>
   * Для каждой подходящей записи раскладка передаёт собственные block, update и
   * remove. Один общий компонент может удалить выбранное обсуждение, не
   * разыскивая его по тексту.
   * </NO-COMMIT> */
  /** Component rendering each occurrence of this type. */
  readonly render: ComponentType<SideBlockRendererProps>;
  /* <NO-COMMIT>
   * Настройки относятся ко всем карточкам типа в этом представлении. Тот же
   * документ можно показать с другими отступами и слоями, передав иной реестр.
   * </NO-COMMIT> */
  /** Presentation overrides used by all occurrences of the registered type. */
  readonly layout?: {
    /* <NO-COMMIT>
     * Привязка к верху задаёт исходную позицию: у одиночной ветки ответы растут
     * вниз. Две ветки общего слоя у одного якоря всё равно должны разойтись.
     * </NO-COMMIT> */
    /** Preferred alignment before collision handling. */
    readonly alignment?: SideLayoutColumnOptions["alignment"];
    /* <NO-COMMIT>
     * Ноль ставит тип вплотную к краю даже при ненулевом отступе стороны.
     * Отрицательное значение заводит карточку на страницу; для full смещение
     * пропускается.
     * </NO-COMMIT> */
    /** Signed distance from the page edge, in CSS pixels. */
    readonly offset?: number;
    /* <NO-COMMIT>
     * Одна карточка может входить сразу в два слоя и косвенно передавать сдвиг
     * между ними. Без общего имени две боковые карточки могут занимать одно и
     * то же место.
     * </NO-COMMIT> */
    /** Nonempty collision layer names; omitted cards share the implicit layer. */
    readonly layers?: readonly string[];
  };
}
