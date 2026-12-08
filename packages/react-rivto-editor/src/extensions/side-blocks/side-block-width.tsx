/* <NO-COMMIT>
 * При перетаскивании на внешней кромке заметка сразу меняет видимый размер. В
 * документ попадает только итог отпускания, поэтому Undo снимает весь жест за
 * один шаг независимо от числа движений.
 * </NO-COMMIT> */
import { useLayoutEffect, useRef } from "react";
import { editorControlProps } from "../../constants";
import type { SideBlockPlacement } from "./side-blocks-store";
import { MIN_SIDE_BLOCK_WIDTH } from "./side-block-width-value";

/* <NO-COMMIT>
 * Одиночная стрелка сдвигает внешний край на 10 CSS-пикселей. Для Shift берём
 * пять таких шагов, чтобы ручкой можно было менять размер и крупнее.
 * </NO-COMMIT> */
const KEYBOARD_RESIZE_STEP = 10;

/* <NO-COMMIT>
 * Один захват хранит начальные измерения и последнее превью. При отмене
 * достаточно снять локальный размер: для возврата к ширине из документа не
 * нужен обратный шаг в истории.
 * </NO-COMMIT> */
/** Active pointer resize with the inline preference restored on cancellation. */
interface SideBlockWidthGesture {
  /* <NO-COMMIT>
   * Все последующие события сверяем с этим ID. Отпускание другого пальца не
   * должно завершить или отменить изменение ширины первым пальцем.
   * </NO-COMMIT> */
  readonly pointerId: number;
  /* <NO-COMMIT>
   * Захват принадлежит элементу ручки, хотя временная ширина задана на всей
   * карточке. При очистке с этой ручки также снимается признак подсветки.
   * </NO-COMMIT> */
  readonly handle: HTMLElement;
  /* <NO-COMMIT>
   * clientX отсчитывается от окна. Даже если курсор вышел за пределы ручки,
   * ширину можно вычислить по смещению от этой начальной точки.
   * </NO-COMMIT> */
  readonly startX: number;
  /* <NO-COMMIT>
   * Начинаем с фактической ширины элемента. Если места до края окна меньше
   * предпочтительного размера, первое движение продолжит видимую ширину без
   * скачка.
   * </NO-COMMIT> */
  readonly startWidth: number;
  /* <NO-COMMIT>
   * Разность clientX измерена после масштабирования CSS. Делим её на отношение
   * экранной ширины к ширине раскладки, чтобы ручка следовала за указателем.
   * </NO-COMMIT> */
  readonly scale: number;
  /* <NO-COMMIT>
   * Для левой и правой заметок хост вычисляет разные пределы от их закреплённых
   * кромок до края окна. Один начатый жест использует предел своей стороны.
   * </NO-COMMIT> */
  readonly maximum: number;
  /* <NO-COMMIT>
   * Это значение видит пользователь до отпускания. Сравнение с начальной
   * шириной позволяет уйти от края и вернуться к нему без записи в историю.
   * </NO-COMMIT> */
  width: number;
}

/* <NO-COMMIT>
 * Хост сообщает видимую ширину и предел у этой кромки, а также знает ID записи,
 * которую надо изменить. Благодаря этому ручка может показать превью, не читая
 * и не изменяя документ на каждом движении.
 * </NO-COMMIT> */
/** Props for one side note's outer-edge width control. */
interface SideBlockWidthHandleProps {
  /* <NO-COMMIT>
   * На элементе всей заметки уже может быть сохранённый размер. Жест кладёт
   * поверх него отдельное CSS-свойство и удаляет только его.
   * </NO-COMMIT> */
  /** Positioned side item receiving the live preview. */
  readonly item: HTMLElement;
  /* <NO-COMMIT>
   * У боковой заметки закреплена ближняя к странице кромка. Для full обе кромки
   * определяет хост, и компонент ручки для такой карточки не создаётся.
   * </NO-COMMIT> */
  /** Side whose outer edge moves while its page-facing edge remains pinned. */
  readonly placement: Exclude<SideBlockPlacement, "full">;
  /* <NO-COMMIT>
   * Доступное значение разделителя соответствует ширине в текущей раскладке.
   * При нехватке места оно может оказаться меньше предпочтения, записанного в
   * документе.
   * </NO-COMMIT> */
  /** Current rendered width exposed to assistive technology. */
  readonly width: number;
  /* <NO-COMMIT>
   * Предел относится к конкретной стороне страницы. Поэтому стрелка наружу у
   * уже сжатой левой заметки может ничего не изменить, пока у правой есть место
   * для полного шага.
   * </NO-COMMIT> */
  /** Current side-specific viewport limit in local CSS pixels. */
  readonly maximumWidth: number;
  /* <NO-COMMIT>
   * При отпускании с новым размером и при действенной клавише передаём одно
   * число. За время движения указателя этот обработчик не вызывается.
   * </NO-COMMIT> */
  /** Persists one completed pointer or keyboard adjustment. */
  readonly updateWidth: (width: number) => void;
}

/* <NO-COMMIT>
 * Контроллер действует только для одной ручки. Слушатели Escape и потери фокуса
 * нужны на время захвата, иначе уже закрытая заметка продолжила бы реагировать
 * на команды окна.
 * </NO-COMMIT> */
/** Owns one side note's transient preview and pointer-capture resources. */
class SideBlockWidthController {
  /* <NO-COMMIT>
   * Пока этот захват активен, второй pointerdown пропускаем. Смена пальца не
   * должна сбросить ширину, уже показанную первому указателю.
   * </NO-COMMIT> */
  private gesture: SideBlockWidthGesture | undefined;

  /* <NO-COMMIT>
   * Контроллер привязан к одному элементу и одной стороне. Координату указателя
   * он получит при начале жеста, поэтому два последовательных захвата могут
   * начать с разных фактических размеров.
   * </NO-COMMIT> */
  /**
   * Creates a controller borrowed by one mounted outer-edge handle.
   *
   * @param item - Positioned side item whose inline preference previews width.
   * @param placement - Side determining the moving outer edge and drag direction.
   * @param maximumWidth - Current viewport space beyond the pinned page-facing edge.
   * @param updateWidth - Persistence callback invoked once after a completed change.
   */
  constructor(
    /* <NO-COMMIT>
     * Размер снимаем с внешнего элемента заметки. Восьмипиксельная зона самой
     * ручки задаёт только область попадания и для расчёта ширины не годится.
     * </NO-COMMIT> */
    private readonly item: HTMLElement,
    /* <NO-COMMIT>
     * При перемещении влево левая заметка расширяется, а правая сужается.
     * Сторона физическая, поэтому знак смещения не зависит от направления
     * текста.
     * </NO-COMMIT> */
    private readonly placement: Exclude<SideBlockPlacement, "full">,
    /* <NO-COMMIT>
     * При одинаковой предпочтительной ширине пределы слева и справа могут
     * различаться. Берём максимум, рассчитанный хостом для этой кромки, и для
     * мыши, и для стрелок.
     * </NO-COMMIT> */
    private readonly maximumWidth: number,
    /* <NO-COMMIT>
     * Контроллер передаёт только итоговую ширину. Содержимое карточки могло
     * измениться на другой реплике во время жеста, поэтому снимок всей записи
     * здесь не нужен.
     * </NO-COMMIT> */
    private readonly updateWidth: (width: number) => void,
  ) {}

  /* <NO-COMMIT>
   * Перехватываем только начавшийся жест основной кнопки. Иначе то же нажатие
   * могло бы запустить выбор текста или перенос блока одновременно с захватом
   * ручки.
   * </NO-COMMIT> */
  /**
   * Starts a primary-button resize without writing document history.
   *
   * @param event - Pointer down on the outer-edge separator.
   * @param handle - Separator that owns capture until completion or cancellation.
   * @returns Captures the pointer and snapshots the current rendered width.
   * @throws If pointer capture fails after the gesture has started.
   */
  start(event: PointerEvent, handle: HTMLElement): void {
    if (event.button !== 0 || this.gesture) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const startWidth = this.item.offsetWidth;
    this.gesture = {
      pointerId: event.pointerId,
      handle,
      startX: event.clientX,
      startWidth,
      /* <NO-COMMIT>
       * При масштабе два экранное смещение на двадцать пикселей означает
       * прибавку десяти к ширине раскладки. Нулевая измеренная ширина не даёт
       * вычислить отношение, тогда принимаем масштаб за единицу.
       * </NO-COMMIT> */
      scale: (startWidth && this.item.getBoundingClientRect().width / startWidth) || 1,
      maximum: this.maximumWidth,
      width: startWidth,
    };
    /* <NO-COMMIT>
     * Даже после выхода указателя за тонкую ручку движения и отпускание
     * остаются у неё. Потеря фокуса окна отменяет превью, если отпускание
     * прошло уже за окном.
     * </NO-COMMIT> */
    try {
      handle.setPointerCapture(event.pointerId);
      handle.dataset.resizing = "true";
      const view = this.item.ownerDocument.defaultView;
      view?.addEventListener("blur", this.cancel);
      view?.addEventListener("keydown", this.cancelOnEscape, true);
    /* <NO-COMMIT>
     * Браузер может отказать в захвате указателя. Очищаем состояние перед
     * передачей ошибки, чтобы следующая попытка не выглядела вторым жестом при
     * ещё занятой ручке.
     * </NO-COMMIT> */
    } catch (error) {
      this.cancel();
      throw error;
    }
  }

  /* <NO-COMMIT>
   * Координата чужого указателя не влияет на показанную ширину. Движение своего
   * указателя меняет только превью, поэтому реплики пока видят прежнюю запись.
   * </NO-COMMIT> */
  /**
   * Applies a bounded local preview for the active pointer.
   *
   * @param event - Captured pointer movement; unrelated pointers are ignored.
   * @returns Updates only the rendered preferred width, without document writes.
   */
  move(event: PointerEvent): void {
    const active = this.gesture;
    if (!active || active.pointerId !== event.pointerId) {
      return;
    }
    /* <NO-COMMIT>
     * Считаем смещение от старта с поправкой на масштаб. Кромки зеркальны: одна
     * и та же положительная разница clientX расширяет правую заметку и сужает
     * левую.
     * </NO-COMMIT> */
    const delta = (event.clientX - active.startX) / active.scale;
    const directedDelta = this.placement === "left" ? -delta : delta;
    active.width = this.normalize(active.startWidth + directedDelta, active.maximum);
    this.preview(active.width);
  }

  /* <NO-COMMIT>
   * Координата отпускания может отличаться от последнего движения. Для
   * подтверждения пересчитываем ширину по pointerup, для отмены его координата
   * не нужна.
   * </NO-COMMIT> */
  /**
   * Restores transient styles and optionally persists one completed gesture.
   *
   * @param event - Pointer release, cancellation, or lost capture.
   * @param outcome - Whether the latest pointer position should be committed.
   * @returns Matching cancellation performs no write; a no-op release also skips history.
   */
  finish(event: PointerEvent, outcome: "commit" | "cancel"): void {
    const active = this.gesture;
    if (!active || active.pointerId !== event.pointerId) {
      return;
    }
    if (outcome === "commit") {
      this.move(event);
    }
    /* <NO-COMMIT>
     * Если отпустить ручку в исходной точке или на том же пределе, запись width
     * останется прежней. В частности, отсутствие явной ширины не заменится
     * числом текущей ширины по умолчанию.
     * </NO-COMMIT> */
    const changed = outcome === "commit" && active.width !== active.startWidth;
    const width = active.width;
    this.cancel();
    if (changed) {
      this.updateWidth(width);
    }
  }

  /* <NO-COMMIT>
   * При фокусе на ручке стрелка наружу расширяет заметку, внутрь — сужает.
   * Обработанную стрелку подавляем, чтобы она не передвинула заодно курсор
   * текста страницы.
   * </NO-COMMIT> */
  /**
   * Commits one physical arrow-key step from the current rendered width.
   *
   * @param event - Keyboard input delivered by the focused separator.
   * @returns Supported horizontal arrows commit one bounded width update.
   */
  resizeWithKeyboard(event: KeyboardEvent): void {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const movesOutward =
      (this.placement === "left" && event.key === "ArrowLeft") ||
      (this.placement === "right" && event.key === "ArrowRight");
    /* <NO-COMMIT>
     * Клавиша сразу подтверждает новый размер без ожидания pointerup. Если
     * кромка уже у предела, даже Shift со своим шагом в 50 пикселей не создаёт
     * лишнего явного размера.
     * </NO-COMMIT> */
    const step = event.shiftKey ? KEYBOARD_RESIZE_STEP * 5 : KEYBOARD_RESIZE_STEP;
    const width = this.normalize(
      this.item.offsetWidth + (movesOutward ? step : -step),
      this.maximumWidth,
    );
    if (width !== this.item.offsetWidth) {
      this.updateWidth(width);
    }
  }

  /* <NO-COMMIT>
   * Убираем только ширину жеста. Если другая реплика за это время изменила
   * предпочтение, после отмены видно новое значение. До освобождения захвата
   * обнуляем жест, поскольку может прийти lostpointercapture.
   * </NO-COMMIT> */
  /**
   * Cancels the active gesture and restores its original inline preference.
   *
   * @returns Releases capture and listeners; repeated calls have no effect.
   */
  readonly cancel = (): void => {
    const active = this.gesture;
    if (!active) {
      return;
    }
    this.gesture = undefined;
    const view = this.item.ownerDocument.defaultView;
    view?.removeEventListener("blur", this.cancel);
    view?.removeEventListener("keydown", this.cancelOnEscape, true);
    active.handle.removeAttribute("data-resizing");
    this.item.style.removeProperty("--rivto-side-block-resize-width");
    if (active.handle.hasPointerCapture(active.pointerId)) {
      active.handle.releasePointerCapture(active.pointerId);
    }
  };

  /* <NO-COMMIT>
   * Отдельное свойство ширины перекрывает ширину из React, пока указатель
   * движется. Обновление документа в эти же кадры не должно затереть превью или
   * потребовать восстановления старой записи при отмене.
   * </NO-COMMIT> */
  /**
   * Applies one preview value while CSS retains viewport and host constraints.
   *
   * @param width - Preferred width in local CSS pixels.
   * @returns Updates the item without triggering React or document history.
   */
  private preview(width: number): void {
    this.item.style.setProperty("--rivto-side-block-resize-width", `${width}px`);
  }

  /* <NO-COMMIT>
   * Ширину ограничиваем минимумом формата и максимумом текущей стороны.
   * Округление до CSS-пикселя выполняем в конце, поэтому мелкие движения
   * вычисляются от исходной координаты без накопления погрешности.
   * </NO-COMMIT> */
  /**
   * Clamps a requested width to persisted and currently reachable bounds.
   *
   * @param width - Unbounded local CSS-pixel preference.
   * @param maximum - Current viewport-derived upper bound.
   * @returns Rounded width accepted by persistence and reachable by the grip.
   */
  private normalize(width: number, maximum: number): number {
    return Math.round(Math.max(MIN_SIDE_BLOCK_WIDTH, Math.min(maximum, width)));
  }

  /* <NO-COMMIT>
   * Слушаем Escape на окне в фазе захвата. Во время изменения ширины клавиша
   * снимает превью до обработчиков панели и не должна заодно отменять её
   * выделение.
   * </NO-COMMIT> */
  /**
   * Cancels pointer preview before Escape can reach surrounding editor UI.
   *
   * @param event - Captured window keyboard event.
   * @returns Escape rolls back the gesture; other keys retain native behavior.
   */
  private readonly cancelOnEscape = (event: KeyboardEvent): void => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      this.cancel();
    }
  };
}

/* <NO-COMMIT>
 * Разделитель можно выбрать Tab и сдвинуть стрелками. Та же внешняя кромка
 * принимает указатель, так что у обоих способов ввода общие пределы размера.
 * </NO-COMMIT> */
/**
 * Renders one discoverable separator on a side note's moving outer edge.
 *
 * @param props - Mounted item, side, current preference, and commit callback.
 * @param props.item - Positioned side item receiving transient width previews.
 * @param props.placement - Left or right side determining physical direction.
 * @param props.width - Current rendered width exposed as the separator value.
 * @param props.maximumWidth - Current side-specific viewport limit.
 * @param props.updateWidth - Callback persisting one completed adjustment.
 * @returns An accessible pointer and keyboard width control.
 */
export function SideBlockWidthHandle({
  item,
  placement,
  width,
  maximumWidth,
  updateWidth,
}: SideBlockWidthHandleProps) {
  const controller = useRef<SideBlockWidthController | null>(null);
  /* <NO-COMMIT>
   * Видимая ширина меняется на каждом шаге и потому не входит в зависимости
   * эффекта. Простое обновление её значения в ARIA не должно оборвать захват
   * посреди движения.
   * </NO-COMMIT> */
  useLayoutEffect(() => {
    const resize = new SideBlockWidthController(item, placement, maximumWidth, updateWidth);
    controller.current = resize;
    /* <NO-COMMIT>
     * Если заметка исчезла до отпускания, снимаем превью и слушатели окна без
     * вызова сохранения. Это же завершает старый жест при замене DOM-элемента.
     * </NO-COMMIT> */
    return () => {
      controller.current = null;
      resize.cancel();
    };
  }, [item, placement, maximumWidth, updateWidth]);

  /* <NO-COMMIT>
   * Значение и максимум ARIA приходят из раскладки этой стороны. Указатель
   * подтверждает размер отпусканием, а клавиатура — сразу после шага стрелки.
   * </NO-COMMIT> */
  return (
    <div
      {...editorControlProps}
      className="rivto-side-block-resize"
      data-side-block-resize={placement}
      role="separator"
      tabIndex={0}
      aria-label={`Resize ${placement} side note`}
      aria-orientation="vertical"
      aria-valuemin={MIN_SIDE_BLOCK_WIDTH}
      aria-valuemax={maximumWidth}
      aria-valuenow={width}
      /* <NO-COMMIT>
       * Передаём элемент из currentTarget, чтобы захватить указатель именно на
       * ручке. Начальный размер при этом будет снят с карточки целиком.
       * </NO-COMMIT> */
      onPointerDown={(event) => controller.current?.start(event.nativeEvent, event.currentTarget)}
      /* <NO-COMMIT>
       * Наведение на ручку само по себе не создаёт превью. До захвата или при
       * другом pointerId координаты события пропускаются.
       * </NO-COMMIT> */
      onPointerMove={(event) => controller.current?.move(event.nativeEvent)}
      /* <NO-COMMIT>
       * Завершаем жест только для захваченного указателя. К этому моменту
       * заметка уже показала новый размер локально, теперь его можно передать
       * хранилищу.
       * </NO-COMMIT> */
      onPointerUp={(event) => controller.current?.finish(event.nativeEvent, "commit")}
      /* <NO-COMMIT>
       * Отмена браузером убирает превью немедленно. Если у заметки прежде не
       * было явного width, она снова принимает текущий размер по умолчанию.
       * </NO-COMMIT> */
      onPointerCancel={(event) => controller.current?.finish(event.nativeEvent, "cancel")}
      /* <NO-COMMIT>
       * Если захват оборвался раньше отпускания, оставляем документ в прежнем
       * состоянии. После штатного окончания уже нет активного жеста, который
       * такое событие могло бы отменить.
       * </NO-COMMIT> */
      onLostPointerCapture={(event) => controller.current?.finish(event.nativeEvent, "cancel")}
      /* <NO-COMMIT>
       * Стрелки работают, когда разделитель получил клавиатурный фокус.
       * Обрабатываем только горизонтальное направление, чтобы прочие клавиши
       * оставались доступны обычной навигации.
       * </NO-COMMIT> */
      onKeyDown={(event) => controller.current?.resizeWithKeyboard(event.nativeEvent)}
    />
  );
}
