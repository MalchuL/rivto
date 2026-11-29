/**
 * The sandboxed iframe that runs a widget's HTML.
 *
 * @module
 */
import { HtmlEditorPointerTargets } from "./html-editor-pointer-targets";
import { useHtmlFrame, type UseHtmlFrameOptions } from "./use-html-frame";

/**
 * Runs a widget's HTML in a sandboxed iframe.
 *
 * The sandbox allows scripts and forms but not `allow-same-origin`, so the
 * widget cannot read the editor's DOM, cookies or storage. It talks to the
 * editor only through the message bridge (`window.rivto`).
 *
 * The page is rebuilt when its source, sizing, interactivity, pointer-region
 * settings or unsafe grant changes. Node and context updates are posted into
 * the running page, so widget state such as a running timer survives.
 *
 * For interactive occurrences, transparent targets are laid over the iframe
 * where the widget reports editor pointer regions, so pressing there reaches
 * the surface: on the canvas it selects and moves the element; in a Page block
 * the targets act as block-selection anchors.
 *
 * @param options - HTML source, node snapshot, and frame options.
 * @param options.source - The widget's HTML.
 * @param options.node - Document data posted to the widget as `rivto.node`.
 * @param options.context - Presentation posted to the widget as `rivto.context`.
 * @param options.fit - `auto` grows with the block content; `fill` fills the element box.
 * @param options.height - Current height for the auto-sized frame, including while a new page starts.
 * @param options.onSizeMeasured - Receives the current viewport width and capped content height.
 * @param options.limits - Frame limits of the extension installation.
 * @param options.interactive - Whether widget writes and editor pointer targets are enabled.
 * @param options.unsafeAccess - Editor access for an Unsafe HTML block, if any.
 * @param options.onCommand - Receives validated pointer notifications and writes.
 * @returns The iframe and its editor pointer targets inside a positioned container.
 */
export function HtmlFrame(options: UseHtmlFrameOptions) {
  const { iframeRef, srcDoc, height, editorPointerRegions } = useHtmlFrame(options);
  const fill = options.fit === "fill";
  return (
    <div
      className={fill ? "html-frame-container html-frame-container-fill" : "html-frame-container"}
    >
      <iframe
        ref={iframeRef}
        aria-label={options.context.preview ? "HTML widget preview" : "HTML widget"}
        className={fill ? "html-surface-frame html-surface-frame-fill" : "html-surface-frame"}
        sandbox="allow-scripts allow-forms"
        referrerPolicy="no-referrer"
        srcDoc={srcDoc}
        style={fill ? undefined : { height }}
      />
      {options.interactive && (
        <HtmlEditorPointerTargets
          regions={editorPointerRegions}
          blockSelectionAnchor={options.node.kind === "block"}
        />
      )}
    </div>
  );
}
