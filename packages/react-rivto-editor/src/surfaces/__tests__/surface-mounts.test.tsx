/** @jest-environment ./jest-browser-environment.mjs */
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { createTestCoreEditor, createTestReactEditor, TestPanel } from "../../test-utils";
import { SurfaceBoundary } from "../surface";

/**
 * Shows state local to each occurrence of the same mounted component.
 *
 * @returns A button that increments its own count.
 */
function Counter() {
  const [count, setCount] = useState(0);
  return (
    <button type="button" onClick={() => setCount((value) => value + 1)}>
      {count}
    </button>
  );
}

const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
let previousActEnvironment: boolean | undefined;
let core: Awaited<ReturnType<typeof createTestCoreEditor>>;
let panel: ReturnType<typeof createTestReactEditor>;
let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(async () => {
  previousActEnvironment = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  core = await createTestCoreEditor();
  panel = createTestReactEditor({ editor: core });
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});

afterEach(async () => {
  act(() => root.unmount());
  await panel.editor.destroy();
  await core.destroy();
  container.remove();
  environment.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
});

test.each(["beforeSurface", "afterSurface"] as const)(
  "preserves the surviving %s mount when an earlier occurrence suspends and reactivates",
  (position) => {
    const { extensions } = panel.editor;
    const provider = { id: "test.mount-provider", setup: () => {} };

    const removeProvider = extensions.install(provider);
    extensions.install({
      id: "test.dependent-mount",
      requires: [provider.id],
      setup: () => {
        extensions.mount(Counter, position);
      },
    });
    extensions.mount(Counter, position);
    act(() =>
      root.render(
        <TestPanel panel={panel}>
          <SurfaceBoundary type="block">
            <main />
          </SurfaceBoundary>
        </TestPanel>,
      ),
    );
    const [dependent, survivor] = Array.from(container.querySelectorAll("button"));
    expect(container.firstElementChild).toBe(
      position === "beforeSurface" ? dependent : container.querySelector("main"),
    );
    act(() => survivor!.click());
    expect(survivor?.textContent).toBe("1");

    act(() => removeProvider());
    expect(container.querySelectorAll("button")).toHaveLength(1);
    expect(container.querySelector("button")).toBe(survivor);
    expect(container.querySelector("button")?.textContent).toBe("1");
    expect(dependent?.isConnected).toBe(false);

    act(() => {
      extensions.install(provider);
    });
    const [remaining, reactivated] = Array.from(container.querySelectorAll("button"));
    expect(remaining).toBe(survivor);
    expect(remaining?.textContent).toBe("1");
    expect(reactivated?.textContent).toBe("0");
  },
);
