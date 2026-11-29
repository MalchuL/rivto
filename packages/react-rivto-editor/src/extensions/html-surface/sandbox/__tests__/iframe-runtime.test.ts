import {
  HTML_DISABLE_AUTOMATIC_REGIONS_ATTRIBUTE,
  HTML_DISABLE_EDGE_REGIONS_ATTRIBUTE,
  HTML_DRAG_HANDLE_ATTRIBUTE,
  HTML_IFRAME_MESSAGE_NAMESPACE,
  HTML_INTERACTIVE_ATTRIBUTE,
} from "../../constants";
import { DEFAULT_HTML_SURFACE_LIMITS } from "../../options";
import type { HtmlBlockView, HtmlWidgetContext } from "../../types";
import { UNSAFE_HTML_METHODS } from "../../unsafe/unsafe-requests";
import type { HtmlHostMessage } from "../frame-messages";
import {
  bridgeCoreScript,
  connectionTeardownScript,
  frameHeightScript,
  pointerNotificationScript,
} from "../runtime/bridge-runtime";
import { editorPointerRegionScript } from "../runtime/editor-pointer-region-runtime";
import { unsafeAccessScript } from "../runtime/unsafe-runtime";

const { readFileSync } = import.meta.jest.requireActual<{
  readFileSync: (path: URL, encoding: "utf8") => string;
}>("node:fs");

test.each([
  [
    "bridge-runtime",
    [
      bridgeCoreScript(),
      pointerNotificationScript(),
      frameHeightScript(),
      connectionTeardownScript(),
    ].join("\n"),
  ],
  [
    "editor-pointer-region-runtime",
    editorPointerRegionScript(5, DEFAULT_HTML_SURFACE_LIMITS.editorPointerEdgeWidth),
  ],
  ["unsafe-runtime", unsafeAccessScript(true)],
])("%s emits the same code as its JavaScript reference", (name, script) => {
  expect(script.trim()).toBe(readRuntimeReference(name));
});

/**
 * Reads the iframe script after the reference file's metadata header.
 *
 * Substitutes shared constants and the configured default edge width, leaving
 * the rest of the script for exact comparison.
 *
 * @param name - Reference file name without the extension.
 * @returns JavaScript with current constants and edge width, normalized line
 * endings, and surrounding whitespace removed.
 */
function readRuntimeReference(name: string): string {
  const reference = readFileSync(
    new URL(`../runtime/reference/${name}.js`, import.meta.url),
    "utf8",
  ).replace(/\r\n/g, "\n");
  const headerEnd = reference.indexOf("\n\n");
  expect(headerEnd).toBeGreaterThan(0);
  return reference
    .slice(headerEnd + 2)
    .trim()
    .replaceAll("__HTML_DRAG_HANDLE_ATTRIBUTE__", () => HTML_DRAG_HANDLE_ATTRIBUTE)
    .replaceAll("__HTML_INTERACTIVE_ATTRIBUTE__", () => HTML_INTERACTIVE_ATTRIBUTE)
    .replaceAll(
      "__HTML_DISABLE_AUTOMATIC_REGIONS_ATTRIBUTE__",
      () => HTML_DISABLE_AUTOMATIC_REGIONS_ATTRIBUTE,
    )
    .replaceAll(
      "__HTML_DISABLE_EDGE_REGIONS_ATTRIBUTE__",
      () => HTML_DISABLE_EDGE_REGIONS_ATTRIBUTE,
    )
    .replaceAll("__EDITOR_POINTER_EDGE_WIDTH__", () =>
      String(DEFAULT_HTML_SURFACE_LIMITS.editorPointerEdgeWidth),
    )
    .replaceAll("__UNSAFE_HTML_METHODS__", () => JSON.stringify(UNSAFE_HTML_METHODS));
}

type WidgetApi = {
  readonly node: HtmlBlockView | null;
  readonly props: HtmlBlockView["props"] | null;
  readonly context: HtmlWidgetContext | null;
  readonly ready: () => Promise<HtmlBlockView>;
  readonly subscribe: (listener: (node: HtmlBlockView) => void) => () => void;
  readonly subscribeContext: (listener: (context: HtmlWidgetContext) => void) => () => void;
  readonly setProp: (key: string, value: unknown) => void;
  readonly setProps: (props: HtmlBlockView["props"]) => void;
  readonly setListProps: (props: HtmlBlockView["listProps"]) => void;
  readonly setContent: (content: string) => void;
};

const namespace = HTML_IFRAME_MESSAGE_NAMESPACE;
const token = "test-widget-document";
const initialNode: HtmlBlockView = {
  kind: "block",
  id: "widget",
  type: "html",
  content: "<p>First snapshot</p>",
  props: { count: 0 },
  listProps: {},
  pluginData: {},
  childIds: [],
  context: { mode: "block", selected: false, preview: false },
};

/**
 * Executes the JavaScript reference with isolated window and message-port doubles.
 *
 * @returns The installed widget API and the events and messages available to the host.
 */
function startReferenceBridge() {
  const { fn } = import.meta.jest;
  const window = Object.assign(new EventTarget(), {
    innerWidth: 240,
    setTimeout: fn<void, [callback: () => void, delay: number]>(),
  });
  const port1 = Object.assign(new EventTarget(), { start: fn(), close: fn(), postMessage: fn() });
  const port2 = new EventTarget();
  const parent = { postMessage: fn() };
  const document = {
    body: { scrollHeight: 41, getBoundingClientRect: () => ({ bottom: 42.2 }) },
  };
  const start = new Function(
    "window",
    "parent",
    "MessageChannel",
    "namespace",
    "token",
    "document",
    "ResizeObserver",
    `${readRuntimeReference("bridge-runtime")}
return window.rivto;`,
  );
  const api: WidgetApi = start(
    window,
    parent,
    function () {
      return { port1, port2 };
    },
    namespace,
    token,
    document,
    undefined,
  );

  /**
   * Delivers a host message to the widget port with its protocol envelope.
   *
   * @param message - Host message body.
   * @param envelope - Overrides used to simulate a message from another document or namespace.
   * @returns The widget's message listeners have run.
   */
  const deliver = (message: HtmlHostMessage, envelope = { namespace, token }): void => {
    port1.dispatchEvent(new MessageEvent("message", { data: { ...envelope, ...message } }));
  };
  return { api, window, document, parent, port1, port2, deliver };
}

test("connects once and resolves ready with the first matching node snapshot", async () => {
  const { api, parent, port1, port2, deliver } = startReferenceBridge();
  expect(port1.start).toHaveBeenCalledTimes(1);
  expect(parent.postMessage.mock.calls).toEqual([
    [{ namespace, token, kind: "ready" }, "*", [port2]],
  ]);
  const waiting = api.ready();
  const message = { kind: "node", node: initialNode } as const;
  deliver(message, { namespace, token: "another-document" });
  deliver(message, { namespace: "another-namespace", token });
  expect([api.node, api.props, api.context]).toEqual([null, null, null]);

  deliver(message);
  await expect(waiting).resolves.toEqual(initialNode);
  await expect(api.ready()).resolves.toEqual(initialNode);
  expect(api.props).toEqual(initialNode.props);
  expect(api.context).toEqual(initialNode.context);
});

test("notifies context listeners separately and releases both subscriptions", () => {
  const { api, deliver } = startReferenceBridge();
  const onNode = import.meta.jest.fn();
  const onContext = import.meta.jest.fn();
  const unsubscribeNode = api.subscribe(onNode);
  const unsubscribeContext = api.subscribeContext(onContext);
  deliver({ kind: "node", node: initialNode });
  expect(onNode.mock.calls).toEqual([[initialNode]]);
  expect(onContext).not.toHaveBeenCalled();

  const selected = { ...initialNode.context, selected: true };
  deliver({ kind: "context", context: selected });
  deliver({ kind: "context", context: { ...selected } });
  expect(onNode).toHaveBeenCalledTimes(1);
  expect(onContext.mock.calls).toEqual([[selected]]);
  expect(api.context).toEqual(selected);

  unsubscribeNode();
  unsubscribeContext();
  const updated = { ...initialNode, props: { count: 1 } };
  deliver({ kind: "node", node: updated });
  expect(api.node).toEqual(updated);
  expect(onNode).toHaveBeenCalledTimes(1);
  expect(onContext).toHaveBeenCalledTimes(1);
});

test("sends all four write commands through the transferred connection", () => {
  const { api, port1, parent } = startReferenceBridge();
  api.setProp("count", 1);
  api.setProps({ count: 2, label: "Counter" });
  api.setListProps({ checked: true });
  api.setContent("<p>Updated</p>");
  expect(port1.postMessage.mock.calls).toEqual([
    [{ namespace, token, kind: "set-prop", key: "count", value: 1 }],
    [{ namespace, token, kind: "set-props", props: { count: 2, label: "Counter" } }],
    [{ namespace, token, kind: "set-list-props", listProps: { checked: true } }],
    [{ namespace, token, kind: "set-content", content: "<p>Updated</p>" }],
  ]);
  expect(parent.postMessage).toHaveBeenCalledTimes(1);
});

test("reports the viewport width and content height after parsing, then closes on pagehide", () => {
  const { window, document, port1 } = startReferenceBridge();
  window.dispatchEvent(new Event("resize"));
  expect(port1.postMessage).not.toHaveBeenCalled();
  window.addEventListener("DOMContentLoaded", () => {
    document.body.scrollHeight = 50;
  });
  window.dispatchEvent(new Event("DOMContentLoaded"));
  expect(port1.postMessage).not.toHaveBeenCalled();
  window.setTimeout.mock.calls[0]![0]();
  window.dispatchEvent(new Event("load"));
  window.innerWidth = 300;
  window.dispatchEvent(new Event("resize"));
  document.body.scrollHeight = 70;
  window.dispatchEvent(new Event("resize"));
  expect(port1.postMessage.mock.calls).toEqual([
    [{ namespace, token, kind: "resize", width: 240, height: 50 }],
    [{ namespace, token, kind: "resize", width: 300, height: 50 }],
    [{ namespace, token, kind: "resize", width: 300, height: 70 }],
  ]);
  expect(port1.close).not.toHaveBeenCalled();
  window.dispatchEvent(new Event("pagehide"));
  expect(port1.close).toHaveBeenCalledTimes(1);
});
