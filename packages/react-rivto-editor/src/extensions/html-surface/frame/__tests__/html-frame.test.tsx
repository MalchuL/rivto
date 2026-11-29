/** @jest-environment ./jest-browser-environment.mjs */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { HtmlFrame } from "../html-frame";
import { HTML_IFRAME_MESSAGE_NAMESPACE } from "../../constants";
import { DEFAULT_HTML_SURFACE_LIMITS } from "../../options";

test("only the authenticated document port receives snapshots, permission decisions and updates", () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const node = {
    kind: "block" as const,
    id: "one",
    type: "html",
    content: "",
    props: {},
    childIds: [],
    pluginData: {},
    listProps: {},
  };
  const context = { selected: false, mode: "block" as const, preview: false };
  let denials = 0;
  let reads = 0;
  const blocks = {
    getRootIds: () => {
      reads++;
      return [];
    },
    getParentId: () => null,
    getChildIds: () => [],
    getBlockNode: () => undefined,
    updateBlock: () => {
      throw new Error("Unexpected update");
    },
  };
  const access = {
    enabled: false,
    isAuthorized: () => false,
    onDenied: () => {
      denials++;
    },
    panelBlocks: blocks,
    editorBlocks: blocks,
  };
  let height: number | undefined;
  const render = (label: string, source = "<p>One</p>") =>
    act(() =>
      root.render(
        <HtmlFrame
          fit="auto"
          source={source}
          node={{ ...node, props: { label } }}
          context={context}
          height={height}
          onSizeMeasured={(size) => {
            height = size.height;
          }}
          interactive
          onCommand={() => {}}
          unsafeAccess={access}
          limits={DEFAULT_HTML_SURFACE_LIMITS}
        />,
      ),
    );
  const messages: unknown[] = [];
  let closed = false;
  const port = {
    postMessage: (data: unknown) => {
      messages.push(data);
    },
    close: () => {
      closed = true;
    },
    onmessage: null as ((event: { data: unknown }) => void) | null,
  };
  try {
    render("original");
    const iframe = host.querySelector("iframe")!;
    expect(iframe.getAttribute("aria-label")).toBe("HTML widget");
    expect(iframe.hasAttribute("title")).toBe(false);
    expect(iframe.hasAttribute("name")).toBe(false);
    let windowPosts = 0;
    iframe.contentWindow!.postMessage = () => {
      windowPosts++;
    };
    const firstSource = iframe.srcdoc;
    const token = JSON.parse(/var token = ("[^"]+")/.exec(firstSource)![1]!);
    const data = { namespace: HTML_IFRAME_MESSAGE_NAMESPACE, kind: "ready", token };
    window.dispatchEvent(
      Object.assign(new Event("message"), { data, source: iframe.contentWindow, ports: [port] }),
    );
    expect(messages.at(-1)).toEqual(
      expect.objectContaining({
        kind: "node",
        node: expect.objectContaining({ props: { label: "original" } }),
      }),
    );
    port.onmessage!({
      data: {
        ...data,
        kind: "unsafe-request",
        id: 1,
        target: "panel",
        method: "getRootIds",
        args: [],
      },
    });
    expect(denials).toBe(1);
    expect(reads).toBe(0);
    expect(messages.at(-1)).toEqual(
      expect.objectContaining({ kind: "unsafe-result", error: "Editor access is disabled" }),
    );
    iframe.dispatchEvent(new Event("load"));
    render("updated");
    expect(iframe.srcdoc).toBe(firstSource);
    expect(messages.at(-1)).toEqual(
      expect.objectContaining({
        kind: "node",
        node: expect.objectContaining({ props: { label: "updated" } }),
      }),
    );
    expect(windowPosts).toBe(0);
    Object.defineProperty(iframe, "clientWidth", { value: 240 });
    act(() => port.onmessage!({ data: { ...data, kind: "resize", width: 240, height: 140 } }));
    render("updated");
    expect(iframe.style.height).toBe("140px");
    render("updated", "<p>Replacement</p>");
    expect(iframe.srcdoc).not.toBe(firstSource);
    expect(closed).toBe(true);
    act(() => port.onmessage!({ data: { ...data, kind: "resize", width: 240, height: 60 } }));
    expect(iframe.style.height).toBe("140px");
  } finally {
    act(() => root.unmount());
    host.remove();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
  expect(closed).toBe(true);
});

test.each([undefined, 80.25])(
  "an auto-sized frame keeps its capped height until a current measurement arrives (cached height %s)",
  (cachedHeight) => {
    const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
    const previous = environment.IS_REACT_ACT_ENVIRONMENT;
    environment.IS_REACT_ACT_ENVIRONMENT = true;
    const host = document.body.appendChild(document.createElement("div"));
    const root = createRoot(host);
    const onSizeMeasured = import.meta.jest.fn();
    const port = {
      postMessage: () => {},
      close: () => {},
      onmessage: null as ((event: { data: unknown }) => void) | null,
    };
    const render = (height: number | undefined) =>
      act(() =>
        root.render(
          <HtmlFrame
            fit="auto"
            source="<p>Tall</p>"
            height={height}
            node={{
              kind: "block",
              id: "tall",
              type: "html",
              content: "",
              props: {},
              listProps: {},
              pluginData: {},
              childIds: [],
            }}
            context={{ mode: "block", selected: false, preview: false }}
            interactive
            limits={{ ...DEFAULT_HTML_SURFACE_LIMITS, maxBlockHeight: 80.25 }}
            onSizeMeasured={onSizeMeasured}
            onCommand={() => {}}
          />,
        ),
      );
    try {
      render(cachedHeight);
      const iframe = host.querySelector("iframe")!;
      Object.defineProperty(iframe, "clientWidth", { value: 240 });
      expect(iframe.style.height).toBe("80.25px");
      const token = JSON.parse(/var token = ("[^"]+")/.exec(iframe.srcdoc)![1]!);
      const envelope = { namespace: HTML_IFRAME_MESSAGE_NAMESPACE, token };
      window.dispatchEvent(
        Object.assign(new Event("message"), {
          data: { ...envelope, kind: "ready" },
          source: iframe.contentWindow,
          ports: [port],
        }),
      );
      act(() => port.onmessage!({ data: { ...envelope, kind: "resize", width: 480, height: 20 } }));
      expect(iframe.style.height).toBe("80.25px");
      expect(onSizeMeasured).not.toHaveBeenCalled();
      act(() => port.onmessage!({ data: { ...envelope, kind: "resize", width: 240, height: 60 } }));
      expect(iframe.style.height).toBe("80.25px");
      render(60);
      expect(iframe.style.height).toBe("60px");
      act(() =>
        port.onmessage!({ data: { ...envelope, kind: "resize", width: 240, height: 500 } }),
      );
      render(80.25);
      expect(iframe.style.height).toBe("80.25px");
      expect(onSizeMeasured.mock.calls).toEqual([
        [{ width: 240, height: 60 }],
        [{ width: 240, height: 80.25 }],
      ]);
    } finally {
      act(() => root.unmount());
      host.remove();
      environment.IS_REACT_ACT_ENVIRONMENT = previous;
    }
  },
);
