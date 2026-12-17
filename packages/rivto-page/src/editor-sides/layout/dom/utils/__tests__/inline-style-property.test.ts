/** Temporary inline writes respect the browser serialization and authored priorities. */
import {
  captureInlineProperty,
  restoreInlineProperty,
  setInlinePixelValue,
} from "../inline-style-property";

test("does not repeat normalized writes and restores the authored style exactly", () => {
  let value = "3em";
  let priority = "important";
  let writes = 0;
  const style = {
    /**
     * Returns the current fake inline value.
     *
     * @returns Browser-serialized inline value.
     */
    getPropertyValue() {
      return value;
    },
    /**
     * Returns the current fake inline priority.
     *
     * @returns Authored inline priority.
     */
    getPropertyPriority() {
      return priority;
    },
    /**
     * Applies Chromium-like two-decimal serialization to generated pixel values.
     *
     * @param _property - Ignored property name supplied by the production helper.
     * @param next - Requested inline value.
     * @param nextPriority - Requested inline priority.
     * @returns Applies the normalized fake inline style.
     */
    setProperty(_property: string, next: string, nextPriority?: string) {
      writes += 1;
      value = next.endsWith("px") ? `${Number.parseFloat(next).toFixed(2)}px` : next;
      priority = nextPriority ?? "";
    },
  };
  const tracked = captureInlineProperty(style, "margin-bottom");
  expect(setInlinePixelValue(style, "margin-bottom", 1987.6666, tracked)).toBe(true);
  expect(value).toBe("1987.67px");
  expect(setInlinePixelValue(style, "margin-bottom", 1987.6666, tracked)).toBe(false);
  expect(writes).toBe(1);
  expect(setInlinePixelValue(style, "margin-bottom", 1987.671, tracked)).toBe(false);
  expect(setInlinePixelValue(style, "margin-bottom", 1987.671, tracked)).toBe(false);
  expect(writes).toBe(2);
  expect(restoreInlineProperty(style, "margin-bottom", tracked)).toBe(true);
  expect(value).toBe("3em");
  expect(priority).toBe("important");
  expect(restoreInlineProperty(style, "margin-bottom", tracked)).toBe(false);
  expect(writes).toBe(3);
});
