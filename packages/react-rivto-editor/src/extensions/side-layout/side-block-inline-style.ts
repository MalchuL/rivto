/* <NO-COMMIT>
 * Изменяется отдельное свойство inline-стиля. Соседние свойства строки страницы
 * могут принадлежать другим расширениям, поэтому копировать всю строку style
 * для восстановления нельзя.
 * </NO-COMMIT> */
type InlineStyle = Pick<
  CSSStyleDeclaration,
  "getPropertyPriority" | "getPropertyValue" | "setProperty"
>;

/* <NO-COMMIT>
 * Авторское объявление переживает все проходы измерения. Два изменяемых поля
 * описывают только последнюю временную запись, их можно обновлять при каждом
 * новом запросе.
 * </NO-COMMIT> */
/** Authored inline property state plus the last generated browser serialization. */
export interface TrackedInlineStyle {
  /* <NO-COMMIT>
   * Здесь остаются исходные единицы, например 3em. После снятия резерва строка
   * снова должна реагировать на размер шрифта, даже если временно отступ
   * задавался в пикселях.
   * </NO-COMMIT> */
  /** Original inline property value, or an empty string if unset. */
  readonly value: string;
  /* <NO-COMMIT>
   * Потеря important изменила бы победителя в каскаде. Приоритет сохраняется
   * как для временного размера, так и для возврата исходного объявления.
   * </NO-COMMIT> */
  /** Original inline property priority. */
  readonly priority: string;
  /* <NO-COMMIT>
   * Число хранится отдельно от строки: два разных запроса в дробных пикселях
   * браузер может записать совершенно одинаково.
   * </NO-COMMIT> */
  /** Exact numeric target last passed to the inline style. */
  requested?: number;
  /* <NO-COMMIT>
   * В кэше остаётся именно строка после чтения из CSSOM. Сравнение с исходной
   * строкой запроса могло бы бесконечно переписывать уже округлённый размер.
   * </NO-COMMIT> */
  /** Inline value read back after writing that target. */
  serialized?: string;
}

/* <NO-COMMIT>
 * Захватываем значение и приоритет до первой записи. Пустая строка тоже важна:
 * при снятии резерва свойство должно снова определяться каскадом.
 * </NO-COMMIT> */
/**
 * Captures an authored inline value and priority before temporary layout writes.
 *
 * @param style - Inline style declaration containing the authored property.
 * @param property - CSS property whose authored state must be restored.
 * @returns Original property state with no generated value recorded yet.
 */
export function captureInlineStyle(style: InlineStyle, property: string): TrackedInlineStyle {
  return {
    value: style.getPropertyValue(property),
    priority: style.getPropertyPriority(property),
  };
}

/* <NO-COMMIT>
 * Возвращаем признак изменения свойства после сериализации. Вызов setProperty
 * сам по себе ещё не повод заново измерять все строки страницы.
 * </NO-COMMIT> */
/**
 * Applies generated pixels once per target and reports the browser's serialized effect.
 *
 * A changed target may serialize to the current value. That setter is remembered but
 * reported as unchanged so normalized values cannot schedule another measurement loop.
 *
 * @param style - Inline style declaration owning the generated property.
 * @param property - CSS property to update.
 * @param pixels - Exact generated target in CSS pixels.
 * @param tracked - Original state and the last generated serialization.
 * @returns Whether the property's serialized value or priority changed.
 */
export function setGeneratedCssPixels(
  style: InlineStyle,
  property: string,
  pixels: number,
  tracked: TrackedInlineStyle,
): boolean {
  const current = style.getPropertyValue(property);
  const currentPriority = style.getPropertyPriority(property);
  /* <NO-COMMIT>
   * Совпасть должны и числовой запрос, и прочитанное из стиля значение с
   * приоритетом. Если кто-то изменил свойство между проходами, кэш не помешает
   * применить нужный размер заново.
   * </NO-COMMIT> */
  if (
    tracked.requested === pixels &&
    tracked.serialized === current &&
    currentPriority === tracked.priority
  ) {
    return false;
  }
  style.setProperty(property, `${pixels}px`, tracked.priority);
  tracked.requested = pixels;
  /* <NO-COMMIT>
   * Новый дробный размер может округлиться к уже записанному. Запоминаем новый
   * запрос, но оставляем результат false: повторная раскладка из-за этой записи
   * ничего не изменит.
   * </NO-COMMIT> */
  tracked.serialized = style.getPropertyValue(property);
  return tracked.serialized !== current || style.getPropertyPriority(property) !== currentPriority;
}

/* <NO-COMMIT>
 * Возвращаем всё исходное объявление, например 3em с important. При следующем
 * освобождении уже восстановленное свойство пропускается без записи в DOM.
 * </NO-COMMIT> */
/**
 * Restores an authored inline style only when its value or priority differs.
 *
 * @param style - Inline style declaration owning the temporary property.
 * @param property - CSS property to restore.
 * @param tracked - Authored inline value and priority captured before layout.
 * @returns Whether restoration changed the inline style.
 */
export function restoreInlineStyle(
  style: InlineStyle,
  property: string,
  tracked: TrackedInlineStyle,
): boolean {
  if (
    style.getPropertyValue(property) === tracked.value &&
    style.getPropertyPriority(property) === tracked.priority
  ) {
    return false;
  }
  style.setProperty(property, tracked.value, tracked.priority);
  return true;
}
