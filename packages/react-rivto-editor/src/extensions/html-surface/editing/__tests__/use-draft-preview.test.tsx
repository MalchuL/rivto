/** @jest-environment ./jest-browser-environment.mjs */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { DEFAULT_HTML_SURFACE_LIMITS } from "../../options";
import { useDraftPreview } from "../use-draft-preview";

/**
 * Renders a preview for each supplied source draft.
 *
 * @param props - Draft from the test renderer.
 * @param props.html - Current HTML source.
 * @param props.propsText - Current JSON text, or an empty object when omitted.
 * @returns The real preview pane for the draft.
 */
function Preview({ html, propsText = "{}" }: { html: string; propsText?: string }) {
  return useDraftPreview(
    true,
    { html, propsText },
    {
      node: {
        kind: "block",
        id: "preview",
        type: "html",
        content: "",
        props: {},
        listProps: {},
        pluginData: {},
        childIds: [],
      },
      selected: false,
      limits: DEFAULT_HTML_SURFACE_LIMITS,
    },
  );
}

test("the draft preview opens immediately and waits for 400 ms of inactivity after edits", () => {
  const { jest } = import.meta;
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  jest.useFakeTimers();
  try {
    act(() => root.render(<Preview html="<p>Original</p>" />));
    const iframe = host.querySelector("iframe")!;
    expect(iframe.srcdoc).toContain("<p>Original</p>");
    act(() => root.render(<Preview html="<p>First edit</p>" />));
    act(() => jest.advanceTimersByTime(200));
    act(() => root.render(<Preview html="<p>Last edit</p>" />));
    act(() => jest.advanceTimersByTime(399));
    expect(iframe.srcdoc).toContain("<p>Original</p>");
    act(() => jest.advanceTimersByTime(1));
    expect(iframe.srcdoc).toContain("<p>Last edit</p>");
    act(() => root.render(<Preview html="<p>Invalid draft</p>" propsText="invalid" />));
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Preview paused");
    expect(iframe.srcdoc).toContain("<p>Last edit</p>");
  } finally {
    act(() => root.unmount());
    jest.useRealTimers();
    host.remove();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});
