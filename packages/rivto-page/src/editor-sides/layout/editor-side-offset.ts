import type { EditorSideLayoutOptions, EditorSidePlacement } from "../types";

/**
 * Validates host layout options when the extension is created.
 *
 * @param options - Optional layout configuration owned by the host.
 * @returns Completes validation without changing the configuration.
 * @throws If a side offset is not finite.
 */
export function assertEditorSideLayoutOptions(options: EditorSideLayoutOptions = {}): void {
  for (const placement of ["left", "right"] as const) {
    const column = options[placement];
    if (column?.offset !== undefined && !Number.isFinite(column.offset)) {
      throw new TypeError(`${placement} offset must be a finite number of CSS pixels`);
    }
  }
}

/**
 * Resolves the distance between a side card's inner edge and the editor.
 *
 * A type override takes precedence over its physical side's setting.
 *
 * @param placement - Card's physical placement.
 * @param offset - Card type's optional distance override in CSS pixels.
 * @param options - Host presentation settings.
 * @returns Signed distance in CSS pixels, or undefined for full-width items
 * and unconfigured distances that use the CSS default.
 */
export function getEditorSideOffset(
  placement: EditorSidePlacement,
  offset: number | undefined,
  options?: EditorSideLayoutOptions,
): number | undefined {
  if (placement === "full") {
    return undefined;
  }
  return offset ?? options?.[placement]?.offset;
}
