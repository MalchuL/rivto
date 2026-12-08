/* <NO-COMMIT>
 * Для задержки важен переход из закрытого предпросмотра в открытый. Ref помнит
 * его между правками, даже если на момент открытия показать было нечего.
 * </NO-COMMIT> */
import { useEffect, useMemo, useRef, useState } from "react";
import { HtmlFrame } from "../frame/html-frame";
import type { UseHtmlFrameOptions } from "../frame/use-html-frame";
import { useHtmlWidgetContext } from "../frame/use-html-widget-context";
import { parseWidgetProps } from "../model/widget-props";
import type { HtmlNodeData } from "../types";
import type { HtmlSourceEditorProps } from "./html-source-editor";

type AcceptedDraft = { html: string; props: Record<string, unknown> };
type DraftText = { html: string; propsText: string };

/* <NO-COMMIT>
 * HTML и свойства попадают в iframe только вместе. При ошибке в Props
 * пользователь сразу видит предупреждение, а уже открытый кадр продолжает
 * показывать последнюю принятую пару.
 * </NO-COMMIT> */
/**
 * Accepts one pair of HTML and parsed properties when Preview opens.
 *
 * Subsequent edits wait for the configured idle period before applying. Invalid
 * Props are reported as soon as the draft changes and leave the last valid
 * pair in the preview.
 * Closing the preview releases it, and each edit cancels the preceding timer.
 *
 * @param enabled - Whether the user is previewing the draft.
 * @param draft - Current HTML and editable JSON text.
 * @param delay - Required quiet time after an edit, in milliseconds.
 * @returns The last accepted pair and whether the latest parse failed.
 */
function useAcceptedDraft(enabled: boolean, { html, propsText }: DraftText, delay: number) {
  const [accepted, setAccepted] = useState<AcceptedDraft>();
  const opened = useRef(false);
  /* <NO-COMMIT>
   * Пустое поле Props означает пустой объект. Неверный JSON или значение вроде
   * массива не подходит. При изменении только HTML используем уже разобранные
   * свойства.
   * </NO-COMMIT> */
  const props = useMemo(() => {
    if (!enabled) {
      return undefined;
    }
    try {
      return parseWidgetProps(propsText);
    } catch {
      return undefined;
    }
  }, [enabled, propsText]);
  useEffect(() => {
    if (!enabled) {
      /* <NO-COMMIT>
       * Закрытие освобождает принятую пару. Если пользователь поменяет исходник
       * при выключенном предпросмотре, при новом открытии покажем текущий текст
       * без ожидания старого таймера.
       * </NO-COMMIT> */
      opened.current = false;
      setAccepted(undefined);
      return;
    }
    /* <NO-COMMIT>
     * Открытие с ошибочными Props тоже начинает сеанс. Пока нет допустимой
     * пары, iframe не появляется. Первое исправление JSON в уже открытой панели
     * проходит обычную задержку.
     * </NO-COMMIT> */
    const opening = !opened.current;
    opened.current = true;
    if (!props) {
      return;
    }
    const draft = { html, props };
    /* <NO-COMMIT>
     * Если Props допустимы в момент открытия, запускаем первый кадр сразу.
     * Задержка нужна при вводе в уже работающем предпросмотре.
     * </NO-COMMIT> */
    if (opening) {
      setAccepted(draft);
      return;
    }
    /* <NO-COMMIT>
     * Каждая правка начинает отсчёт заново. По умолчанию в iframe попадёт лишь
     * последняя пара после 400 мс тишины. Закрытие или ошибка Props также
     * отменяют ожидающее обновление.
     * </NO-COMMIT> */
    const timer = window.setTimeout(() => setAccepted(draft), delay);
    return () => window.clearTimeout(timer);
  }, [enabled, html, props, delay]);
  /* <NO-COMMIT>
   * Предупреждение зависит от текущего ввода и исчезает сразу после исправления
   * Props, даже если таймер ещё не передал исправленный черновик в iframe.
   * </NO-COMMIT> */
  return { accepted, error: enabled && props === undefined };
}

/**
 * Shows the current draft in a sandbox with the live occurrence's metadata.
 *
 * Keeps the accepted pair across layout switches. Each mounted frame owns
 * its connection and receives only the capabilities of a preview.
 *
 * @param enabled - Whether to render the preview pane.
 * @param draft - Current text in the editable fields.
 * @param owner - Node metadata, selection, hidden property keys and frame limits.
 * @returns The preview with validation feedback, or null while hidden.
 */
export function useDraftPreview(
  enabled: boolean,
  draft: DraftText,
  {
    node,
    selected,
    limits,
    hiddenProps,
  }: Pick<HtmlSourceEditorProps, "node" | "selected" | "limits" | "hiddenProps">,
) {
  const context = useHtmlWidgetContext(selected, true);
  const { accepted, error } = useAcceptedDraft(enabled, draft, limits.previewDelayMs);
  const snapshot = useMemo(
    () => accepted && previewNode(node, accepted, hiddenProps),
    [accepted, node, hiddenProps],
  );
  if (!enabled) {
    return null;
  }
  return (
    <section aria-label="HTML preview" className="html-draft-preview">
      {error && <p role="alert">Preview paused. Enter a valid JSON object in Props.</p>}
      {accepted && snapshot && (
        <HtmlDraftPreviewFrame
          source={accepted.html}
          node={snapshot}
          context={context}
          limits={limits}
        />
      )}
    </section>
  );
}

/**
 * Renders a draft at its element dimensions or at a locally measured block height.
 *
 * A block draft retains its own height while its preview iframe is mounted.
 * Keeping the measurement in this component lets the preview reuse its height
 * while updated HTML loads and discard it when the preview closes. The live
 * HTML block keeps its own measured height in the block editor's view state.
 *
 * @param props - Draft iframe inputs.
 * @param props.source - Accepted draft HTML.
 * @param props.node - Detached draft snapshot, including element geometry when present.
 * @param props.context - Preview presentation sent to the draft iframe.
 * @param props.limits - Frame limits for this installation.
 * @returns A non-interactive iframe sized for the draft.
 */
function HtmlDraftPreviewFrame(
  props: Pick<UseHtmlFrameOptions, "source" | "node" | "context" | "limits">,
) {
  const [height, setHeight] = useState<number>();
  const { node } = props;
  return (
    <div
      style={
        node.kind === "element" ? { width: node.frame.width, height: node.frame.height } : undefined
      }
    >
      <HtmlFrame
        {...props}
        fit={node.kind === "element" ? "fill" : "auto"}
        height={height}
        onSizeMeasured={(size) => setHeight(size.height)}
        interactive={false}
      />
    </div>
  );
}

/**
 * Projects the draft source and editable properties onto an occurrence snapshot.
 *
 * @param node - Block or element supplying geometry, identity and structural metadata.
 * @param accepted - Source and JSON accepted together after typing paused.
 * @param hiddenProps - Host-owned element properties omitted from the JSON field.
 * @returns A detached view with the source in its persisted location.
 */
function previewNode(
  node: HtmlNodeData,
  accepted: AcceptedDraft,
  hiddenProps?: readonly string[],
): HtmlNodeData {
  if (node.kind === "block") {
    return { ...node, props: accepted.props, content: accepted.html };
  }
  const props = { ...accepted.props };
  for (const key of hiddenProps ?? []) {
    delete props[key];
    if (Object.hasOwn(node.props, key)) {
      props[key] = node.props[key];
    }
  }
  return { ...node, props: { ...props, html: accepted.html } };
}
