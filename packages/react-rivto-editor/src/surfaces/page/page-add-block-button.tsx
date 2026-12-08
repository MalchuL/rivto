/* <NO-COMMIT>
 * Место вставки определяет ближайшая React-панель. Поэтому одна кнопка
 * добавляет блок в конец документа или первым ребёнком пустой заметки, даже
 * если обе панели работают с общим документом.
 * </NO-COMMIT> */
import { cn } from "cn";
import { PlusIcon } from "lucide-react";
import { focusCaret } from "../../block-behaviors/utils/focus-ops";
import { Button } from "../../components/ui/button";
import { editorControlProps } from "../../constants";
import { useReactPanel } from "../../hooks/editor/use-react-panel";

/* <NO-COMMIT>
 * У пустой заметки нет строки, на которую можно навести файл. Кнопка занимает
 * всю доступную ширину, а её текст переносится даже при минимальной ширине
 * карточки.
 * </NO-COMMIT> */
/** Keep the hint readable in narrow panels and the full empty field keyboard-accessible. */
const dropZoneClassName =
  "h-auto min-h-14 w-full cursor-pointer flex-wrap gap-y-0.5 rounded-lg bg-primary/5 text-center text-[0.8125rem] leading-snug whitespace-normal transition-none hover:bg-primary/10 hover:text-foreground";

/* <NO-COMMIT>
 * Хост может использовать кнопку как строку за последним блоком или как
 * единственный элемент пустой панели. В обоих случаях Enter и щелчок вызывают
 * одну команду вставки.
 * </NO-COMMIT> */
/** Presentation and insertion options for a writing panel's add control. */
export type PageAddBlockButtonProps = {
  /* <NO-COMMIT>
   * По умолчанию кнопка добавляет один блок. У завершающих строк номер строки
   * задаёт число новых блоков до каретки, вся серия отменяется одним Undo.
   * </NO-COMMIT> */
  /** Number of consecutive writing blocks to append in one history batch. Defaults to one. */
  readonly count?: number;
  /* <NO-COMMIT>
   * Класс хоста объединяется с оформлением пустой области. Завершающие строки
   * через него получают высоту обычного блока и показывают подпись при
   * наведении или фокусе.
   * </NO-COMMIT> */
  /** Host styling for the button. */
  readonly className?: string;
  /* <NO-COMMIT>
   * Флаг добавляет подсказку и отмечает кнопку для CSS. Перенос принимает сама
   * поверхность Page: кнопке не нужен отдельный обработчик, который мог бы
   * вставить файл второй раз.
   * </NO-COMMIT> */
  /** Show the empty Page's drop hint and highlight its active drop destination. */
  readonly dropZone?: boolean;
  /* <NO-COMMIT>
   * Хост может повторно проверить, что контейнер заметки всё ещё принадлежит
   * хранилищу. Между появлением кнопки и её нажатием другой участник мог
   * переместить или удалить этот блок.
   * </NO-COMMIT> */
  /**
   * Checks host-owned constraints immediately before insertion.
   *
   * @returns False to ignore activation, for example if the host detached the note.
   */
  readonly canInsert?: () => boolean;
};

/* <NO-COMMIT>
 * Первый блок берётся из настроенной фабрики редактора, поэтому тип нового поля
 * определяет хост. После вставки пользователь может сразу печатать в последнем
 * созданном поле.
 * </NO-COMMIT> */
/**
 * Appends default writing blocks and places the caret in the last one.
 *
 * Both keyboard and pointer activation use the nearest mounted panel. Its selection
 * scheduler restores DOM focus after rendering while that selection is still current.
 *
 * @param props - Insertion count, presentation and optional host check.
 * @param props.count - Positive safe integer; defaults to a single block.
 * @param props.className - Styles for the control in its host layout.
 * @param props.dropZone - Present the button as a drop zone inside an empty Page surface.
 * @param props.canInsert - Optional check evaluated on activation before any writes.
 * @returns A keyboard-accessible button bound to this panel.
 * @throws If outside a panel, the count is invalid, or the document rejects insertion.
 */
export function PageAddBlockButton(props: PageAddBlockButtonProps) {
  const { count = 1, className, dropZone, canInsert } = props;
  const panel = useReactPanel();
  /* <NO-COMMIT>
   * Недопустимый count вызывает RangeError уже при отрисовке. Это исключает
   * первую обязательную вставку при нуле и цикл без достижимого конца при
   * бесконечном числе.
   * </NO-COMMIT> */
  if (!Number.isSafeInteger(count) || count < 1) {
    throw new RangeError("PageAddBlockButton count must be a positive integer");
  }
  /* <NO-COMMIT>
   * Без смонтированного DOM-корня некому передать фокус. Если корень исчез или
   * хост запретил вставку, выходим до первого изменения документа и выделения.
   * </NO-COMMIT> */
  /**
   * Appends at this panel's root and keeps each subsequent block beside its predecessor.
   *
   * @returns After scheduling caret restoration, or immediately if insertion is unavailable.
   */
  function appendBlocks(): void {
    const root = panel.getRoot();
    if (!root || canInsert?.() === false) {
      return;
    }
    /* <NO-COMMIT>
     * Первый блок вставляется в корень области панели. Каждый следующий
     * становится соседом предыдущего, поэтому Undo убирает всю серию из того же
     * контейнера.
     * </NO-COMMIT> */
    const lastId = panel.batchUpdates(() => {
      let id = panel.blocks.insertBlock(
        panel.editor.defaultWritingBlockFactory.createEmptyBlock(),
      ).id;
      for (let index = 1; index < count; index += 1) {
        id = panel.blocks.insertBlock(
          panel.editor.defaultWritingBlockFactory.createEmptyBlock(),
          panel.blocks.getInsertionDestinationAfter(id),
        ).id;
      }
      return id;
    });
    /* <NO-COMMIT>
     * Сразу ставим каретку в позицию 0 последнего блока. DOM-фокус ждёт
     * отрисовки именно этой панели и не вытеснит более новое выделение.
     * </NO-COMMIT> */
    focusCaret(panel, root, lastId, 0);
  }
  /* <NO-COMMIT>
   * У завершающей строки видимая подпись всегда «Add block», а доступное имя
   * сообщает реальное число вставок. В пустой области имя берётся из обеих
   * строк видимого текста.
   * </NO-COMMIT> */
  const addLabel = count === 1 ? "Add block" : `Add ${count} blocks`;
  return (
    <Button
      {...editorControlProps}
      type="button"
      variant="ghost"
      className={cn(dropZone && dropZoneClassName, className)}
      data-page-add-drop-zone={dropZone || undefined}
      aria-label={dropZone ? undefined : addLabel}
      onClick={appendBlocks}
    >
      <PlusIcon aria-hidden="true" />
      {dropZone ? renderDropZoneLabel(count) : "Add block"}
    </Button>
  );
}

/* <NO-COMMIT>
 * Первая строка описывает действие кнопки по Enter или щелчку. Вторая сообщает,
 * что сюда можно перенести существующий блок или файл, даже пока панель пуста.
 * </NO-COMMIT> */
/**
 * Describes both actions on the empty panel's button.
 *
 * @param count - Number of writing blocks created by pressing the button.
 * @returns Visible text that also supplies the button's accessible name.
 */
function renderDropZoneLabel(count: number) {
  return (
    <span>
      Press to add {count === 1 ? "a block" : `${count} blocks`}
      <small className="block text-xs font-normal text-muted-foreground">
        or drop a block or file here
      </small>
    </span>
  );
}
