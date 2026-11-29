import { DEFAULT_HTML_SURFACE_LIMITS, resolveHtmlSurfaceLimits } from "../options";
import { htmlSurfaceExtension } from "../extension";

test("omitted options take the documented defaults", () => {
  expect(resolveHtmlSurfaceLimits()).toEqual({
    editorPointerEdgeWidth: 16,
    maxBlockHeight: 720,
    maxEditorPointerRegions: 64,
    previewDelayMs: 400,
  });
  expect(resolveHtmlSurfaceLimits({ maxBlockHeight: 1200 })).toEqual({
    ...DEFAULT_HTML_SURFACE_LIMITS,
    maxBlockHeight: 1200,
  });
});

test.each([-1, 0, 0.5, 1, 12])(
  "uses the configured editor pointer edge width %s",
  (editorPointerEdgeWidth) => {
    expect(resolveHtmlSurfaceLimits({ editorPointerEdgeWidth }).editorPointerEdgeWidth).toBe(
      editorPointerEdgeWidth,
    );
  },
);

test.each([
  { editorPointerEdgeWidth: Number.POSITIVE_INFINITY },
  { editorPointerEdgeWidth: Number.NaN },
  { maxBlockHeight: 0 },
  { maxBlockHeight: -1 },
  { maxBlockHeight: Number.POSITIVE_INFINITY },
  { maxBlockHeight: Number.NaN },
  { previewDelayMs: -1 },
  { previewDelayMs: 2 ** 31 },
  { maxEditorPointerRegions: 0 },
  { maxEditorPointerRegions: 2.5 },
  { maxEditorPointerRegions: Number.POSITIVE_INFINITY },
])("rejects out-of-range options when the extension is created: %p", (options) => {
  expect(() => htmlSurfaceExtension(options)).toThrow(RangeError);
});
