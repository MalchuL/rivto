/**
 * The message protocol between a widget page and the editor, in both directions.
 *
 * Every message carries `{namespace: HTML_IFRAME_MESSAGE_NAMESPACE, token}`. Incoming messages
 * are untrusted and validated here before anything acts on them; outgoing
 * messages are built here so their shape is defined in one place.
 *
 * @module
 */
import { isDangerousKey, isPortableRecord, isPortableValue } from "@chulane/rivto-utils";
import { HTML_IFRAME_MESSAGE_NAMESPACE } from "../constants";
import type {
  HtmlEditorPointerRegion,
  HtmlNodeView,
  HtmlWidgetCommand,
  HtmlWidgetContext,
} from "../types";
import {
  parseUnsafeHtmlRequest,
  type UnsafeHtmlRequest,
  type UnsafeHtmlRequestInput,
  type UnsafeHtmlResult,
} from "../unsafe/unsafe-requests";

/**
 * Every validated message a widget page may send to the editor.
 *
 * - Widget commands ({@link HtmlWidgetCommand}): pointer presses and writes.
 * - `ready`: the bridge has started; sent once per page load with the private port.
 * - `resize`: the page's content height and the viewport width used to check
 *   whether the measurement still matches the editor layout. Both are in CSS pixels.
 * - `editor-pointer-regions`: areas where a press should reach the editor for
 *   Page block selection or Edgeless element selection and movement.
 * - `unsafe-request`: an Unsafe HTML widget calls `rivto.panel` / `rivto.reactEditor`.
 * - `unsafe-denied`: a widget touched `rivto.panel` while access is off.
 */
export type HtmlFrameMessage =
  | HtmlWidgetCommand
  | { readonly kind: "ready" }
  | { readonly kind: "resize"; readonly width: number; readonly height: number }
  | {
      readonly kind: "editor-pointer-regions";
      readonly regions: readonly HtmlEditorPointerRegion[];
    }
  | { readonly kind: "unsafe-request"; readonly request: UnsafeHtmlRequest }
  | { readonly kind: "unsafe-denied" };

/**
 * Expected fields of a bridge message before the editor validates it.
 *
 * Unsafe requests carry their fields alongside `kind`. Region reports may
 * include empty rectangles, which the parser drops after clipping.
 */
type HtmlFrameMessageInput = {
  readonly namespace: typeof HTML_IFRAME_MESSAGE_NAMESPACE;
  readonly token: string;
} & (
  | Exclude<HtmlFrameMessage, { kind: "editor-pointer-regions" | "unsafe-request" }>
  | {
      readonly kind: "editor-pointer-regions";
      readonly regions: readonly HtmlEditorPointerRegion[];
    }
  | ({ readonly kind: "unsafe-request" } & UnsafeHtmlRequestInput)
);

/** Resolved block frame values for the sandbox stylesheet, separate from widget data. */
export interface HtmlBlockFrameStyle {
  readonly radius: string;
  readonly cornerShape: string;
  readonly borderColor: string;
}

/**
 * Every message the editor sends to a widget page.
 *
 * - `node`: a new snapshot (`rivto.node`), including its context.
 * - `context`: presentation changed but the data did not (`rivto.context`).
 * - `unsafe-result`: the answer to an `unsafe-request`.
 */
export type HtmlHostMessage =
  | {
      readonly kind: "node";
      readonly node: HtmlNodeView;
      readonly blockStyle?: HtmlBlockFrameStyle;
    }
  | {
      readonly kind: "context";
      readonly context: HtmlWidgetContext;
      readonly blockStyle?: HtmlBlockFrameStyle;
    }
  | ({ readonly kind: "unsafe-result" } & UnsafeHtmlResult);

/**
 * Posts an editor message to a widget page's port, adding the namespace and token.
 *
 * @param port - The document's connected endpoint.
 * @param token - The document's secret.
 * @param message - Message body.
 * @returns The message has been queued on the port.
 */
export function postHostMessage(port: MessagePort, token: string, message: HtmlHostMessage): void {
  port.postMessage({ namespace: HTML_IFRAME_MESSAGE_NAMESPACE, token, ...message });
}

/**
 * Parses one untrusted message when it belongs to the given document.
 *
 * Messages with another namespace or token, unknown kinds, and malformed payloads
 * (including non-JSON values and prototype keys in writes) yield `undefined`.
 *
 * @param data - Handshake from the iframe window or payload from its port.
 * @param token - Secret of the document allowed to send.
 * @param maxEditorPointerRegions - Longest editor-pointer-region list accepted; longer lists are rejected.
 * @returns The validated message, or undefined.
 */
export function parseFrameMessage(
  data: HtmlFrameMessageInput,
  token: string,
  maxEditorPointerRegions: number,
): HtmlFrameMessage | undefined;
export function parseFrameMessage(
  data: unknown,
  token: string,
  maxEditorPointerRegions: number,
): HtmlFrameMessage | undefined;
export function parseFrameMessage(
  data: unknown,
  token: string,
  maxEditorPointerRegions: number,
): HtmlFrameMessage | undefined {
  if (!data || typeof data !== "object") {
    return undefined;
  }
  const message = data as Record<string, unknown>;
  if (message.namespace !== HTML_IFRAME_MESSAGE_NAMESPACE || message.token !== token) {
    return undefined;
  }
  switch (message.kind) {
    case "ready":
    case "unsafe-denied":
      return { kind: message.kind };
    case "resize":
      return typeof message.width === "number" &&
        Number.isFinite(message.width) &&
        message.width > 0 &&
        typeof message.height === "number" &&
        Number.isFinite(message.height)
        ? { kind: "resize", width: message.width, height: message.height }
        : undefined;
    case "editor-pointer-regions":
      return parseEditorPointerRegions(message.regions, maxEditorPointerRegions);
    case "unsafe-request": {
      const request = parseUnsafeHtmlRequest(message);
      return request && { kind: "unsafe-request", request };
    }
    default:
      return parseWidgetCommand(message);
  }
}

/**
 * Parses the pointer notification and document writes a widget can send.
 *
 * @param message - Message that already matched this document's envelope.
 * @returns The command, or undefined for an unknown kind or invalid payload.
 */
function parseWidgetCommand(message: Record<string, unknown>): HtmlWidgetCommand | undefined {
  switch (message.kind) {
    case "pointerdown":
      if (
        typeof message.ctrlKey !== "boolean" ||
        typeof message.metaKey !== "boolean" ||
        typeof message.shiftKey !== "boolean" ||
        typeof message.altKey !== "boolean"
      ) {
        return undefined;
      }
      return {
        kind: "pointerdown",
        ctrlKey: message.ctrlKey,
        metaKey: message.metaKey,
        shiftKey: message.shiftKey,
        altKey: message.altKey,
      };
    case "set-prop":
      return typeof message.key === "string" &&
        isWidgetPropKey(message.key) &&
        isPortableValue(message.value)
        ? { kind: "set-prop", key: message.key, value: message.value }
        : undefined;
    case "set-props":
      return isPortableRecord(message.props)
        ? { kind: "set-props", props: message.props }
        : undefined;
    case "set-list-props":
      return isPortableRecord(message.listProps)
        ? { kind: "set-list-props", listProps: message.listProps }
        : undefined;
    case "set-content":
      return typeof message.content === "string"
        ? { kind: "set-content", content: message.content }
        : undefined;
    default:
      return undefined;
  }
}

/**
 * Validates editor pointer regions and clips them to the unit viewport.
 *
 * @param value - Untrusted region list.
 * @param maxEditorPointerRegions - Longest list accepted.
 * @returns The clipped regions (empty ones dropped), or undefined if the list is too
 * long or any entry is malformed.
 */
function parseEditorPointerRegions(
  value: readonly HtmlEditorPointerRegion[],
  maxEditorPointerRegions: number,
): HtmlFrameMessage | undefined;
function parseEditorPointerRegions(
  value: unknown,
  maxEditorPointerRegions: number,
): HtmlFrameMessage | undefined;
function parseEditorPointerRegions(
  value: unknown,
  maxEditorPointerRegions: number,
): HtmlFrameMessage | undefined {
  if (!Array.isArray(value) || value.length > maxEditorPointerRegions) {
    return undefined;
  }
  const regions: HtmlEditorPointerRegion[] = [];
  for (const item of value) {
    const region = parseRegion(item);
    if (region === undefined) {
      return undefined;
    }
    if (region) {
      regions.push(region);
    }
  }
  return { kind: "editor-pointer-regions", regions };
}

/**
 * Clips one untrusted rectangle to `[0, 1]` on both axes.
 *
 * @param item - Candidate `{x, y, width, height}` record.
 * @returns The clipped region, null when it is empty after clipping, or undefined when malformed.
 */
function parseRegion(item: HtmlEditorPointerRegion): HtmlEditorPointerRegion | null | undefined;
function parseRegion(item: unknown): HtmlEditorPointerRegion | null | undefined;
function parseRegion(item: unknown): HtmlEditorPointerRegion | null | undefined {
  if (!item || typeof item !== "object") {
    return undefined;
  }
  const { x, y, width, height } = item as Record<string, unknown>;
  if (
    typeof x !== "number" ||
    typeof y !== "number" ||
    typeof width !== "number" ||
    typeof height !== "number" ||
    ![x, y, width, height].every(Number.isFinite)
  ) {
    return undefined;
  }
  const clamp = (value: number) => Math.max(0, Math.min(1, value));
  const left = clamp(x);
  const top = clamp(y);
  const right = clamp(x + width);
  const bottom = clamp(y + height);
  if (right <= left || bottom <= top) {
    return null;
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/**
 * Reports whether a widget may write a property with this name.
 *
 * @param key - Property name from a `set-prop` message.
 * @returns True for a nonempty name that is not `__proto__`, `constructor` or
 * `prototype`, which could pollute an object's prototype chain.
 */
function isWidgetPropKey(key: string): boolean {
  return key.length > 0 && !isDangerousKey(key);
}
