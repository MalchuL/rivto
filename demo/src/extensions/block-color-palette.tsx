import { CheckIcon, SlashIcon } from "lucide-react";
import type { CSSProperties } from "react";
import { DEFAULT_BLOCK_BACKGROUND_COLORS } from "../../../packages/react-rivto-editor/src/blocks/style/background-color-constants";

/** Stable persisted block background tokens; empty means the theme default. */
export const BLOCK_BACKGROUND_COLORS = DEFAULT_BLOCK_BACKGROUND_COLORS.filter(
  (color) => color !== "transparent",
);

/** Props for the side-note color swatches. */
interface BlockColorPaletteProps {
  /** Current token, or undefined for a mixed selection. */
  readonly value?: string;
  /** Whether to offer explicit transparency alongside the theme default. */
  readonly includeTransparent?: boolean;
  /** Accessible name for the group of swatches. */
  readonly label: string;
  /**
   * Publishes the selected color without writing to a document.
   *
   * @param value - Chosen token; empty selects the theme default.
   * @returns Completes the caller's selection action.
   */
  readonly onChange: (value: string) => void;
}

/** Inline color token consumed by the existing swatch hover styles. */
interface BlockColorSwatchStyle extends CSSProperties {
  readonly "--block-background": string;
}

/**
 * Renders the side-note color swatches without owning their persistence.
 *
 * Default and transparent remain distinct.
 *
 * @param props - Selected token, accessible group name, and selection callback.
 * @param props.value - Current selected token, or undefined for mixed values.
 * @param props.includeTransparent - Adds an explicit transparent choice when true.
 * @param props.label - Accessible name of the color group.
 * @param props.onChange - Receives the chosen persisted token.
 * @returns A group of focusable swatches.
 */
export function BlockColorPalette({
  value,
  includeTransparent,
  label,
  onChange,
}: BlockColorPaletteProps) {
  const colors = includeTransparent
    ? ["", "transparent", ...BLOCK_BACKGROUND_COLORS.slice(1)]
    : BLOCK_BACKGROUND_COLORS;
  return (
    <div role="group" aria-label={label} className="block-color-swatches">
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
              onClick={() => onChange(color)}
            >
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
