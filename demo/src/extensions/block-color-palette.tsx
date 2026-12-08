import { CheckIcon, SlashIcon } from "lucide-react";
import type { CSSProperties } from "react";
import { DEFAULT_BLOCK_BACKGROUND_COLORS } from "../../../packages/react-rivto-editor/src/blocks/style/background-color-constants";

/* <NO-COMMIT>
 * Имена цветов берутся из той же палитры, что у блочного меню. Пустая строка
 * остаётся первым вариантом: при сохранении заметка переводит её в default.
 * </NO-COMMIT> */
/** Stable persisted block background tokens; empty means the theme default. */
export const BLOCK_BACKGROUND_COLORS = DEFAULT_BLOCK_BACKGROUND_COLORS.filter(
  /* <NO-COMMIT>
   * Прозрачный образец получает собственный значок и второе место в ряду.
   * Убираем его из общего набора, чтобы на выбор не было двух одинаковых
   * кнопок.
   * </NO-COMMIT> */
  (color) => color !== "transparent",
);

/* <NO-COMMIT>
 * Одна палитра обслуживает заливку и контур. Группа получает своё имя,
 * выбранный токен и функцию записи нужного свойства.
 * </NO-COMMIT> */
/** Props for the side-note color swatches. */
interface BlockColorPaletteProps {
  /* <NO-COMMIT>
   * Пустая строка отмечает кнопку Default. При undefined ни один образец не
   * нажат: так можно показать разнородный выбор без подстановки цвета темы.
   * </NO-COMMIT> */
  /** Current token, or undefined for a mixed selection. */
  readonly value?: string;
  /* <NO-COMMIT>
   * Имя группы помогает отличить две одинаковые последовательности образцов в
   * настройках. Внутри группы кнопка называется своим цветом.
   * </NO-COMMIT> */
  /** Accessible name for the group of swatches. */
  readonly label: string;
  /* <NO-COMMIT>
   * Кнопка передаёт ровно один токен. Какое поле контейнера обновится и как
   * закодировать выбор темы, решает владелец этой группы.
   * </NO-COMMIT> */
  /**
   * Publishes the selected color without writing to a document.
   *
   * @param value - Chosen token; empty selects the theme default.
   * @returns Completes the caller's selection action.
   */
  readonly onChange: (value: string) => void;
}

/* <NO-COMMIT>
 * Образец использует общую переменную оформления блоков. Свой CSS-цвет между
 * обычным состоянием и наведением дублировать не требуется.
 * </NO-COMMIT> */
/** Inline color token consumed by the existing swatch hover styles. */
interface BlockColorSwatchStyle extends CSSProperties {
  /* <NO-COMMIT>
   * Для именованного цвета переменная ссылается на тему. У двух специальных
   * вариантов прозрачный фон кнопки, и отличить их позволяют разные значки.
   * </NO-COMMIT> */
  readonly "--block-background": string;
}

/* <NO-COMMIT>
 * Группа рисует стандартный, прозрачный и именованные цвета в одном порядке для
 * заливки и рамки. Независимые value показывают текущий выбор в каждой группе.
 * </NO-COMMIT> */
/**
 * Renders the side-note color swatches without owning their persistence.
 *
 * Default and transparent remain distinct.
 *
 * @param props - Selected token, accessible group name, and selection callback.
 * @param props.value - Current selected token, or undefined for mixed values.
 * @param props.label - Accessible name of the color group.
 * @param props.onChange - Receives the chosen persisted token.
 * @returns A group of focusable swatches.
 */
export function BlockColorPalette({ value, label, onChange }: BlockColorPaletteProps) {
  const colors = ["", "transparent", ...BLOCK_BACKGROUND_COLORS.slice(1)];
  return (
    <div role="group" aria-label={label} className="block-color-swatches">
      {/* <NO-COMMIT>
       * Нажатое состояние берётся из полученного value. Если Undo изменит цвет
       * контейнера, отметка перейдёт к соответствующему образцу.
       * </NO-COMMIT> */}
      {colors.map((color) => {
        const selected = value === color;
        const style: BlockColorSwatchStyle = {
          backgroundColor: "var(--block-background)",
          "--block-background":
            color && color !== "transparent" ? `var(--rivto-block-${color})` : "transparent",
        };
        return (
          <span key={color}>
            <button
              type="button"
              className="block-color-swatch rounded-full p-0"
              aria-label={color || "Default"}
              title={color || "Default"}
              aria-pressed={selected}
              style={style}
              /* <NO-COMMIT>
               * Выбор передаётся наружу сразу по нажатию. У самой палитры нет
               * отдельного черновика, который требовал бы подтверждения или
               * расходился с документом.
               * </NO-COMMIT> */
              onClick={() => onChange(color)}
            >
              {/* <NO-COMMIT>
               * Косая черта выбирает цвет темы, знак ∅ — явную прозрачность.
               * Оба варианта имеют доступное имя. Состояние выбора передаётся
               * через aria-pressed.
               * </NO-COMMIT> */}
              {!color && <SlashIcon aria-hidden="true" />}
              {color === "transparent" && <span aria-hidden="true">∅</span>}
              {color && color !== "transparent" && selected && <CheckIcon aria-hidden="true" />}
            </button>
          </span>
        );
      })}
    </div>
  );
}
