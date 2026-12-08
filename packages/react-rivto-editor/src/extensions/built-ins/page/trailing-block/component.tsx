/* <NO-COMMIT>
 * Каждая завершающая строка использует ту же кнопку, что и пустая заметка. Обе
 * получают фабрику блоков и восстановление каретки от своей панели.
 * </NO-COMMIT> */
/**
 * Editor interaction contracts and operations. Browser editing context is separate from core whole-block selection; document mutations use core managers.
 */
import { createPortal } from "react-dom";
/* <NO-COMMIT>
 * Портал меняет место кнопок в DOM, но команда по-прежнему относится к исходной
 * React-панели. Её кнопки должны оказаться в её собственном слоте.
 * </NO-COMMIT> */
import { PAGE_END_SLOT_SELECTOR } from "../../../../constants";
import { useEditorRoot } from "../../../../hooks";
import { findPanelElements } from "../../../../panels/panel-dom";
import { PageAddBlockButton } from "../../../../surfaces/page/page-add-block-button";
import type { TrailingBlockProps } from "./types";

export type { TrailingBlockProps } from "./types";

const TRAILING_BLOCK_CLASS = "page-trailing-block";

/* <NO-COMMIT>
 * Строки обозначают возможные позиции новой каретки за последним блоком.
 * Например, нажатие третьей добавляет подряд три пишущих блока.
 * </NO-COMMIT> */
/**
 * Renders page-end controls that create every writing block up to the activated row.
 *
 * The current Page owns its ending slot, even inside a host wrapper. Embedded surfaces can supply their
 * own add control without receiving this outer panel's trailing rows.
 *
 * @param props - Configuration from the trailing-block extension.
 * @param props.count - Number of progressively larger insertion targets to display.
 * @returns The controls portaled into this Page's slot, or null until one is mounted.
 */
export function TrailingBlock({ count }: TrailingBlockProps) {
  const { element: root } = useEditorRoot();
  /* <NO-COMMIT>
   * Вложенная панель может стоять в DOM раньше footer основной страницы.
   * Пропускаем её слот, но принимаем собственный слот на любой глубине обычной
   * обёртки. Без такого слота кнопки не выводятся.
   * </NO-COMMIT> */
  const slot = root && findPanelElements(root, PAGE_END_SLOT_SELECTOR)[0];
  if (!slot) {
    return null;
  }

  return createPortal(
    Array.from({ length: count }, (value, index) => {
      const amount = index + 1;
      /* <NO-COMMIT>
       * Номер строки начинается с единицы и задаёт число вставок за одно
       * нажатие. Та же величина входит в доступное имя кнопки, хотя видимая
       * подпись у строк общая.
       * </NO-COMMIT> */
      return (
        <PageAddBlockButton
          key={amount}
          count={amount}
          className={`${TRAILING_BLOCK_CLASS} my-1 box-border flex h-(--rivto-default-block-height) w-full cursor-text items-center justify-start gap-1 rounded border-0 bg-transparent px-2 py-0 text-left [font:inherit] leading-normal text-transparent transition-colors outline-none hover:bg-primary/5 hover:text-primary focus-visible:bg-primary/5 focus-visible:text-primary focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-3.5`}
        />
      );
    }),
    slot,
  );
}
