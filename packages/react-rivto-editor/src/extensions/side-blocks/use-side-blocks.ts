/* <NO-COMMIT>
 * Изменение любого блока может вызвать уведомление документа. Раскладке же
 * нужен новый список лишь при изменении самих привязок, их данных или ширины.
 * </NO-COMMIT> */
import type { DocumentModel } from "@chulane/document-model";
import { useCallback, useMemo, useSyncExternalStore } from "react";
import { getSideBlocks, type SideBlock, type SideBlockReader } from "./side-blocks-store";

/* <NO-COMMIT>
 * Компоненту достаточно прочитать снимок данных и подписаться на следующие
 * изменения. Операции записи карточки и регистрация типов к этой подписке не
 * относятся.
 * </NO-COMMIT> */
/** Change subscription and namespace reads borrowed from a document. */
interface ObservableSideBlockReader extends SideBlockReader {
  /* <NO-COMMIT>
   * Документ возвращает отписку. React вызывает её при смене документа или
   * размонтировании, поэтому старая заметка не продолжит обновлять новый
   * список.
   * </NO-COMMIT> */
  /**
   * Observes changes to the document containing the side blocks.
   *
   * @param listener - Callback invoked when document data changes.
   * @returns Disposer removing this listener.
   */
  readonly subscribe: DocumentModel["subscribe"];
}

/* <NO-COMMIT>
 * Реагируем и на правки с другой реплики, если они меняют прочитанные записи.
 * Любое уведомление требует сверки, но новый массив получит рендерер лишь при
 * другом строковом снимке.
 * </NO-COMMIT> */
/**
 * Subscribes to detached side-block records for one borrowed document.
 *
 * The serialized snapshot remains stable across unrelated document changes.
 *
 * @param document - Document supplying plugin data and change notifications.
 * @returns Current valid side-block records in their persisted display order.
 */
export function useSideBlocks(document: ObservableSideBlockReader): readonly SideBlock[] {
  /* <NO-COMMIT>
   * Замыкание захватывает конкретный документ. При его замене React снимет
   * прежнюю подписку и подключит новую, а повторный рендер того же документа
   * подписку сохранит.
   * </NO-COMMIT> */
  const subscribe = useCallback((listener: () => void) => document.subscribe(listener), [document]);
  /* <NO-COMMIT>
   * getSideBlocks каждый раз создаёт массив. Сравнение сериализованного списка
   * позволяет пропустить рендер после посторонней правки страницы, хотя само
   * чтение и сериализация при сверке всё равно нужны.
   * </NO-COMMIT> */
  const getSnapshot = useCallback(() => JSON.stringify(getSideBlocks(document)), [document]);
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  /* <NO-COMMIT>
   * По новой строке восстанавливаем обычные данные для React. При той же строке
   * useMemo сохраняет прежний массив, даже если документ успел прислать ещё
   * одно уведомление.
   * </NO-COMMIT> */
  return useMemo(() => JSON.parse(snapshot) as SideBlock[], [snapshot]);
}
