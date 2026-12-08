/* <NO-COMMIT>
 * Вложенная панель использует документ хоста, но держит своё выделение. Граница
 * поверхности направляет события из содержимого в эту панель, чтобы работа с
 * текстом заметки не затрагивала выделение страницы.
 * </NO-COMMIT> */
import type { ReactNode } from "react";
import { EditorPanel } from "../../panels/editor-panel/editor-panel";
import { useReactPanel } from "../../hooks";
import { usePageVirtualization } from "../../hooks/editor/use-page-virtualization";
import { SurfaceBoundary } from "../../surfaces/surface";

/* <NO-COMMIT>
 * Пустой ID недопустим для реального элемента, поэтому задаёт заведомо
 * отсутствующий корень холста. Даже зная ID фигуры хоста, панель не может её
 * изменить или удалить. При null или пропуске ID ей был бы виден холст.
 * </NO-COMMIT> */
/**
 * Selects no element tree for Page-only side panels.
 *
 * Persisted element IDs are nonempty, so this cannot collide with document data.
 * This sentinel depends on that validation; use an explicit scope contract if empty IDs become legal.
 */
const ABSENT_ELEMENT_SCOPE = "";

/* <NO-COMMIT>
 * Контейнер определяет область команд редактора. Хост отдельно выбирает её
 * содержимое: список Page, собственные кнопки или другое представление той же
 * заметки.
 * </NO-COMMIT> */
/** Side-block collection and its extension-owned presentation. */
export interface SideBlockEditorProps {
  /* <NO-COMMIT>
   * На верхнем уровне панели видны дети сохранённого контейнера. Сам контейнер
   * остаётся в дереве документа, даже когда из заметки удалена последняя
   * строка.
   * </NO-COMMIT> */
  /** Document block whose children form this panel's root list. */
  readonly rootBlockId: string;
  /* <NO-COMMIT>
   * Потомки получают контекст именно этой панели. Хост может добавить свою
   * кнопку вставки и адресовать новую строку контейнеру текущей заметки.
   * </NO-COMMIT> */
  /** Cards rendered inside the panel. */
  readonly children: ReactNode;
}

/* <NO-COMMIT>
 * Документ и история общие: ребёнка заметки можно изменить обычной командой по
 * ID и восстановить через Undo. При открытии заметки обслуживание карточек
 * получает пустую область элементов, поэтому фигуры хоста остаются на месте.
 * </NO-COMMIT> */
/**
 * Binds an independent panel to one side-block collection.
 *
 * @param props - Collection and cards displayed by the panel.
 * @param props.rootBlockId - Document block whose children appear in the side panel.
 * @param props.children - Rendered side cards.
 * @returns A panel with its registered extension UI; its surface registers the DOM root.
 */
export function SideBlockEditor({ rootBlockId, children }: SideBlockEditorProps) {
  const host = useReactPanel();
  const virtualization = usePageVirtualization();
  /* <NO-COMMIT>
   * Передаём и порог виртуализации, и запас строк за видимой областью. Если
   * хост включил виртуализацию даже для коротких списков, его настройка
   * действует и для заметки из одной строки.
   * </NO-COMMIT> */
  return (
    <EditorPanel
      editor={host.editor}
      rootBlockId={rootBlockId}
      rootElementId={ABSENT_ELEMENT_SCOPE}
      virtualizePageThreshold={virtualization.threshold}
      virtualizePageOverscan={virtualization.overscan}
    >
      <SideBlockEditorRoot>{children}</SideBlockEditorRoot>
    </EditorPanel>
  );
}

/* <NO-COMMIT>
 * Граница объявляет блочную поверхность для любых потомков, включая разметку
 * хоста. По ней обработчики отличают события заметки от событий окружающей
 * страницы.
 * </NO-COMMIT> */
/**
 * Mounts the current editor extension UI around the side panel's content.
 *
 * @param props - Side card children.
 * @param props.children - Cards within the side panel.
 * @returns The side content and the current extension components.
 */
function SideBlockEditorRoot({ children }: { readonly children: ReactNode }) {
  return (
    <SurfaceBoundary type="block">
      <div>{children}</div>
    </SurfaceBoundary>
  );
}
