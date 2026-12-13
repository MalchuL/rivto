/**
 * Keeps one widget page in sync with its block or element.
 *
 * @module
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { BLOCK_ID_ATTRIBUTE, BLOCK_ID_SELECTOR } from "../../../constants";
import type { HtmlSurfaceLimits } from "../options";
import { composeSrcDoc } from "../sandbox/compose-src-doc";
import type { HtmlBlockFrameStyle, HtmlHostMessage } from "../sandbox/frame-messages";
import type {
  HtmlEditorPointerRegion,
  HtmlFrameFit,
  HtmlFrameSize,
  HtmlNodeData,
  HtmlWidgetCommand,
  HtmlWidgetContext,
} from "../types";
import { answerUnsafeHtmlRequest, type UnsafeHtmlFrameAccess } from "../unsafe/unsafe-requests";
import {
  HtmlFrameConnection,
  type HtmlFrameDocument,
  type HtmlFramePortMessage,
} from "./html-frame-connection";

/** Starting height of an auto-sized frame before applying its cap, in CSS pixels. */
const INITIAL_AUTO_HEIGHT = 180;

/** Inputs of {@link useHtmlFrame}. */
export interface UseHtmlFrameOptions {
  /** The widget's HTML. Changing it rebuilds the page. */
  readonly source: string;
  /** Document data. Changes are posted into the running page. */
  readonly node: HtmlNodeData;
  /**
   * Presentation (surface, selection, preview). Posted separately from `node`,
   * so a selection change does not look like a data change to the widget.
   */
  readonly context: HtmlWidgetContext;
  /** `auto` grows with the content (Page); `fill` fills the host box (canvas). Changing it rebuilds the page. */
  readonly fit: HtmlFrameFit;
  /** Current height in CSS pixels. Auto-sized frames use 180 px when absent, subject to the cap. */
  readonly height?: number;
  /**
   * Receives each accepted size measured at the current viewport width.
   *
   * @param size - Measured viewport width and rounded, capped content height in CSS pixels.
   * @returns The owner has received a measurement to use for the frame's height.
   */
  readonly onSizeMeasured?: (size: HtmlFrameSize) => void;
  /** Whether widget writes and editor pointer targets are enabled. False for placement previews. */
  readonly interactive: boolean;
  /**
   * Frame limits of the extension installation. The region limit and the
   * interactive edge width are baked into the page, so changing either
   * rebuilds it. `maxBlockHeight` caps the initial height and later
   * measurements of `auto` frames.
   */
  readonly limits: Pick<
    HtmlSurfaceLimits,
    "editorPointerEdgeWidth" | "maxBlockHeight" | "maxEditorPointerRegions"
  >;
  /** Editor access for an Unsafe HTML block. Changing `enabled` rebuilds the page. */
  readonly unsafeAccess?: UnsafeHtmlFrameAccess;
  /**
   * Receives pointer notifications and writes from the widget, already validated.
   * Not called for non-interactive occurrences.
   *
   * @param command - The command.
   * @returns Nothing. The owner has applied the command.
   */
  readonly onCommand?: (command: HtmlWidgetCommand) => void;
}

/** What {@link HtmlFrame} needs to render. */
export interface UseHtmlFrameResult {
  /** Ref to attach to the iframe; the connection listens for its window. */
  readonly iframeRef: RefObject<HTMLIFrameElement | null>;
  /** The page to load into the iframe's `srcdoc`. */
  readonly srcDoc: string;
  /** Height for `auto` frames, in CSS pixels. Ignored by `fill` frames. */
  readonly height: number;
  /** Where to lay editor pointer targets, as reported by the widget. */
  readonly editorPointerRegions: readonly HtmlEditorPointerRegion[];
}

/**
 * Builds the widget page, connects to it, and keeps it up to date.
 *
 * What rebuilds the page and what does not:
 * - Rebuilt: `source`, `fit`, interactivity, the pointer region limit,
 *   the active edge width or the unsafe grant. Each rebuild gets a new token,
 *   and replacing the connection closes the old page's port.
 *   The applied height remains in place until a current measurement arrives.
 * - Posted into the running page: `node` and `context`, alongside the owning
 *   block's resolved corners and border color. Widget state such as a running
 *   timer or focus survives.
 *
 * Message handlers always read the latest props, not the ones from when the
 * page was built. That is what lets a revoked grant refuse requests that were
 * queued before the revocation.
 *
 * @param options - Source, node, presentation, limits and the command handler.
 * @returns What the frame component renders.
 */
export function useHtmlFrame(options: UseHtmlFrameOptions): UseHtmlFrameResult {
  const { node, context } = options;
  const frameDocument = useFrameDocument(options);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const connectionRef = useRef<HtmlFrameConnection | null>(null);
  const height = Math.min(options.height ?? INITIAL_AUTO_HEIGHT, options.limits.maxBlockHeight);
  const [editorPointerRegions, setEditorPointerRegions] = useState<
    readonly HtmlEditorPointerRegion[]
  >([]);
  // Message handlers outlive renders; they read the newest options through this ref.
  const latest = useRef(options);
  useLayoutEffect(() => {
    latest.current = options;
  });

  // Connect to each new page. The connection sends the current node as soon as
  // the page's bridge is ready, so no update can be lost before that.
  useLayoutEffect(() => {
    const iframe = iframeRef.current;
    if (!iframe) {
      return undefined;
    }
    setEditorPointerRegions([]);
    const connection = new HtmlFrameConnection(iframe, frameDocument, {
      onConnect: () => connection.post(nodeMessage(latest.current, iframe)),
      onMessage: (message) =>
        handleFrameMessage(message, latest.current, connection, {
          iframe,
          setEditorPointerRegions,
        }),
    });
    connectionRef.current = connection;
    return () => {
      connection.dispose();
      connectionRef.current = null;
    };
  }, [frameDocument]);

  useEffect(() => {
    connectionRef.current?.post(nodeMessage(latest.current, iframeRef.current));
  }, [node, frameDocument]);
  useEffect(() => {
    connectionRef.current?.post({
      kind: "context",
      context,
      blockStyle: readBlockFrameStyle(iframeRef.current, latest.current),
    });
  }, [context, frameDocument]);
  return { iframeRef, srcDoc: frameDocument.srcDoc, height, editorPointerRegions };
}

/** A composed page and the token and limits baked into it. */
interface ComposedFrameDocument extends HtmlFrameDocument {
  /** The page to load into the iframe's `srcdoc`. */
  readonly srcDoc: string;
}

/**
 * Composes the widget page, recomposing only when something baked into it changes.
 *
 * Every composition gets a fresh token for the new page and its editor connection.
 * The current token is reused until a value baked into the page changes.
 *
 * @param options - The frame options; only the fields baked into the page are read.
 * @returns The page with its token and editor-pointer-region limit.
 */
function useFrameDocument(options: UseHtmlFrameOptions): ComposedFrameDocument {
  const { source, fit, interactive } = options;
  const { maxEditorPointerRegions } = options.limits;
  const editorPointerEdgeWidth = interactive ? options.limits.editorPointerEdgeWidth : 0;
  const unsafeAccessEnabled = options.unsafeAccess?.enabled;
  return useMemo(() => {
    const token = crypto.randomUUID();
    const srcDoc = composeSrcDoc({
      source,
      token,
      fit,
      interactive,
      maxEditorPointerRegions,
      editorPointerEdgeWidth,
      unsafeAccessEnabled,
    });
    return { token, maxEditorPointerRegions, srcDoc };
  }, [
    source,
    fit,
    interactive,
    maxEditorPointerRegions,
    editorPointerEdgeWidth,
    unsafeAccessEnabled,
  ]);
}

/**
 * Builds the message that delivers the current node and its context to the widget.
 *
 * @param options - The latest frame options.
 * @param options.node - Document data of the block or element.
 * @param options.context - Current presentation.
 * @param iframe - Mounted frame used to resolve the block's current theme.
 * @returns A `node` message; the widget sees its payload as `rivto.node`.
 */
function nodeMessage(
  options: Pick<UseHtmlFrameOptions, "node" | "context">,
  iframe: HTMLIFrameElement | null,
): HtmlHostMessage {
  const { node, context } = options;
  return {
    kind: "node",
    node: { ...node, context },
    blockStyle: readBlockFrameStyle(iframe, options),
  };
}

/**
 * Reads the rendered block corners for a widget document that cannot inherit host CSS.
 *
 * Refreshes on connection, node updates and selection changes. The selected shell
 * supplies the outline, so its widget reserves the normal border with transparent paint.
 *
 * @param iframe - Current frame in the owning panel, absent before mount.
 * @param options - Block identity and whole-block selection for this occurrence.
 * @returns Resolved frame values, or undefined for canvas elements and detached previews.
 */
function readBlockFrameStyle(
  iframe: HTMLIFrameElement | null,
  options: Pick<UseHtmlFrameOptions, "node" | "context">,
): HtmlBlockFrameStyle | undefined {
  const block = iframe?.closest(BLOCK_ID_SELECTOR);
  if (
    !block ||
    options.node.kind !== "block" ||
    block.getAttribute(BLOCK_ID_ATTRIBUTE) !== options.node.id
  ) {
    return undefined;
  }
  const style = getComputedStyle(block);
  return {
    radius: style.borderRadius,
    cornerShape: style.getPropertyValue("corner-shape"),
    borderColor: options.context.selected
      ? "transparent"
      : style.getPropertyValue("--rivto-border"),
  };
}

/** Live iframe width and pointer region state used when handling validated reports. */
interface FrameMessageTarget {
  /** Editor iframe used to reject measurements made at a different width. */
  readonly iframe: HTMLIFrameElement;
  /**
   * Replaces the editor pointer regions.
   *
   * @param regions - Regions reported by the widget.
   * @returns Nothing.
   */
  readonly setEditorPointerRegions: (regions: readonly HtmlEditorPointerRegion[]) => void;
}

/**
 * Handles one validated message from the widget page.
 *
 * - `resize`: delivers the measured size of `auto` frames at the current width,
 *   with height capped at `maxBlockHeight`.
 * - `editor-pointer-regions`: replaces the editor pointer regions of interactive occurrences.
 * - `unsafe-denied` / `unsafe-request`: reports a refused access attempt, or
 *   answers an editor-access request. Only Unsafe HTML blocks handle these.
 * - Anything else is a widget command, passed to `onCommand` when interactive.
 *
 * @param message - The parsed message from the connected widget's port after its handshake.
 * @param current - The latest frame options.
 * @param connection - Connection used to answer access requests.
 * @param state - Iframe width and setter for the editor pointer regions.
 * @returns Nothing. The message has been applied, answered or ignored.
 */
function handleFrameMessage(
  message: HtmlFramePortMessage,
  current: UseHtmlFrameOptions,
  connection: Pick<HtmlFrameConnection, "post">,
  state: FrameMessageTarget,
): void {
  switch (message.kind) {
    case "resize": {
      if (current.fit === "auto") {
        // The widget's innerWidth excludes padding applied to the iframe by the host.
        const { paddingLeft, paddingRight } = getComputedStyle(state.iframe);
        const width =
          state.iframe.clientWidth -
          parseFloat(paddingLeft || "0") -
          parseFloat(paddingRight || "0");
        // An earlier layout report can arrive after the iframe moved to a new width.
        // The browser can round the iframe viewport and host widths differently.
        if (width > 0 && Math.abs(width - message.width) <= 1) {
          const height = clampFrameHeight(message.height, current.limits.maxBlockHeight);
          current.onSizeMeasured?.({ width: message.width, height });
        }
      }
      return;
    }
    case "editor-pointer-regions":
      if (current.interactive) {
        state.setEditorPointerRegions(message.regions);
      }
      return;
    case "unsafe-denied":
      current.unsafeAccess?.onDenied();
      return;
    case "unsafe-request":
      if (current.unsafeAccess) {
        const { unsafeAccess, interactive } = current;
        const result = answerUnsafeHtmlRequest(unsafeAccess, interactive, message.request);
        connection.post({ kind: "unsafe-result", ...result });
      }
      return;
    default:
      if (current.interactive) {
        current.onCommand?.(message);
      }
  }
}

/**
 * Rounds and caps page measurements so widgets cannot grow their blocks without bound.
 *
 * @param height - Height reported by the page, in CSS pixels.
 * @param maxHeight - The configured `maxBlockHeight`, in CSS pixels.
 * @returns The rounded height constrained to 0 through `maxHeight`. A fractional cap is preserved.
 */
export function clampFrameHeight(height: number, maxHeight: number): number {
  return Math.min(maxHeight, Math.max(0, Math.round(height)));
}
