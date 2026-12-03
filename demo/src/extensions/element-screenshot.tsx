import { useReactPanel, type ReactEditorExtension, type ReactPanelApi } from "@chulane/rivto-react";
import { useCallback, useSyncExternalStore, type ReactNode } from "react";
import { isInPanel } from "../../../packages/react-rivto-editor/src/panels/panel-dom";
import { isEdgelessSelectionActive } from "../../../packages/react-rivto-editor/src/extensions/built-ins/selection/edgeless-runtime";
import {
  getScreenshotPadding,
  readScreenshotIds,
  renderScreenshot,
  saveScreenshot,
  type ScreenshotOptions,
} from "./screenshot-image";

const ELEMENT_SCREENSHOT_COMMAND = "demo.elements.screenshot";
const ELEMENT_SCREENSHOT_FILENAME = "rivto-elements.png";

interface ElementScreenshotPanel extends Pick<ReactPanelApi, "getRoot" | "selection"> {
  readonly elements: Pick<ReactPanelApi["elements"], "getElementNode">;
}

/**
 * Resolves rendered canvas hosts for the requested objects and group members.
 *
 * Targets must belong to the current occurrence. Groups have no exportable host
 * of their own. A leaf requested directly and through a group is captured once.
 *
 * @param panel - Mounted occurrence with bounded element reads.
 * @param plane - Transformed canvas plane within its viewport.
 * @param ids - Element IDs and group IDs to resolve.
 * @returns Rendered hosts in ascending stacking order.
 * @throws If an element or any of its group members cannot be captured.
 */
function getElementHosts(
  panel: Pick<ElementScreenshotPanel, "elements">,
  plane: HTMLElement,
  ids: readonly string[],
) {
  const pending = [...ids];
  const visited = new Set<string>();
  const hosts: { node: HTMLElement; zIndex: number; transform: string }[] = [];
  for (let index = 0; index < pending.length; index += 1) {
    const id = pending[index]!;
    if (visited.has(id)) {
      continue;
    }
    visited.add(id);
    const element = panel.elements.getElementNode(id);
    if (element?.type === "group") {
      if (!element.childIds.length) {
        throw new Error(`Element group "${id}" has no rendered members.`);
      }
      pending.push(...element.childIds);
      continue;
    }
    const matches = plane.querySelectorAll<HTMLElement>(
      `[data-canvas-element="${CSS.escape(id)}"]`,
    );
    const node = Array.from(matches).find((match) => isInPanel(plane, match));
    if (!node?.offsetWidth || !node.offsetHeight) {
      throw new Error(`Element "${id}" is not rendered in this panel.`);
    }
    const style = getComputedStyle(node);
    hosts.push({ node, zIndex: Number(style.zIndex) || 0, transform: style.transform });
  }
  return hosts.sort((a, b) => {
    if (a.zIndex !== b.zIndex || a.node === b.node) {
      return a.zIndex - b.zIndex;
    }
    return a.node.compareDocumentPosition(b.node) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
  });
}

/**
 * Captures the specified mounted Edgeless objects at canvas scale.
 *
 * Bounds include each object's rotation. Composition preserves canvas placement,
 * paint order and gaps between targets independently of the viewport zoom or pan.
 * The invoking panel's selection is cleared before the screenshot is rendered.
 *
 * @param panel - Occurrence displaying the canvas and requested objects.
 * @param ids - Rendered element or group IDs to include.
 * @param padding - Background padding on each image edge, in pixels.
 * @returns A promise resolving to one PNG Blob containing the requested objects.
 * @throws If an Edgeless canvas is absent, the target list is empty, or rendering fails.
 */
async function captureElements(
  panel: ElementScreenshotPanel,
  ids: readonly string[],
  padding: number,
): Promise<Blob> {
  const root = panel.getRoot();
  const plane = root?.querySelector<HTMLElement>("[data-edgeless-plane]");
  if (!root?.isConnected || !plane || !isInPanel(root, plane) || !ids.length) {
    throw new Error("Select at least one rendered Edgeless element to capture.");
  }

  const planeTransform = getComputedStyle(plane).transform;
  const zoom = planeTransform === "none" ? 1 : new DOMMatrixReadOnly(planeTransform).a;
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  const targets = getElementHosts(panel, plane, ids).map(({ node, transform }) => {
    const bounds = node.getBoundingClientRect();
    const matrix =
      transform === "none" ? new DOMMatrixReadOnly() : new DOMMatrixReadOnly(transform);
    left = Math.min(left, bounds.left);
    top = Math.min(top, bounds.top);
    right = Math.max(right, bounds.right);
    bottom = Math.max(bottom, bounds.bottom);
    return {
      node,
      width: node.offsetWidth,
      height: node.offsetHeight,
      centerX: (bounds.left + bounds.right) / 2,
      centerY: (bounds.top + bounds.bottom) / 2,
      angle: Math.atan2(matrix.b, matrix.a),
    };
  });
  return renderScreenshot(
    root,
    Math.round((right - left) / zoom),
    Math.round((bottom - top) / zoom),
    targets.map((target) => ({
      ...target,
      centerX: (target.centerX - left) / zoom,
      centerY: (target.centerY - top) / zoom,
    })),
    panel.selection,
    padding,
  );
}

/**
 * Adds an Edgeless save action bound to the current surface's element selection.
 *
 * @param props - Wrapper content supplied by the surface registry.
 * @param props.children - Edgeless surface and its registered extension components.
 * @param props.padding - Background padding on each image edge, in pixels.
 * @returns The save control followed by the intact Edgeless surface.
 */
function ElementScreenshotControl({
  children,
  padding,
}: {
  readonly children?: ReactNode;
  readonly padding: number;
}) {
  const panel = useReactPanel();
  const selection = panel.selection;
  const subscribe = useCallback((listen: () => void) => selection.subscribe(listen), [selection]);
  const hasSelection = () => {
    const snapshot = selection.snapshot();
    return isEdgelessSelectionActive(snapshot) && Boolean(snapshot?.elements?.length);
  };
  const enabled = useSyncExternalStore(subscribe, hasSelection, hasSelection);

  return (
    <>
      <div className="demo-toolbar-main demo-element-screenshot">
        <button
          type="button"
          disabled={!enabled}
          onClick={() => {
            const ids = selection.get()?.elements ?? [];
            void saveScreenshot(ELEMENT_SCREENSHOT_FILENAME, () =>
              captureElements(panel, ids, padding),
            ).catch((error: unknown) =>
              window.alert(error instanceof Error ? error.message : String(error)),
            );
          }}
        >
          Save element screenshot…
        </button>
      </div>
      {children}
    </>
  );
}

/**
 * Creates the demo element screenshot extension with its PNG export settings.
 *
 * @param options - Options shared by the command and save action for this installation.
 * @returns Extension that uses the configured padding, or 8 pixels on each edge by default.
 * @throws If the padding is invalid.
 */
export function elementScreenshotExtension(options: ScreenshotOptions = {}): ReactEditorExtension {
  const padding = getScreenshotPadding(options);
  return {
    id: "demo.element-screenshot",
    /**
     * Installs the capture command and an Edgeless-only surface wrapper.
     *
     * @param editor - Demo runtime owning the command registry and surface contributions.
     * @returns After the command and wrapper are registered with extension-owned cleanup.
     * @throws If the command or wrapper cannot be registered.
     */
    setup(editor) {
      const command = editor.commands.register(
        ELEMENT_SCREENSHOT_COMMAND,
        /**
         * Resolves explicit IDs or the active selection of the current canvas.
         *
         * @param payload - Optional array of element or group IDs.
         * @returns A promise resolving to the captured PNG.
         * @throws If arguments or targets are invalid, or capture fails.
         */
        async (payload) => {
          const ids = readScreenshotIds(payload);
          const panel = editor.panels.getActive() ?? editor.panels.getDefault();
          if (!panel) {
            throw new Error("Open an Edgeless panel before capturing elements.");
          }
          const current = panel.selection.get();
          return captureElements(
            panel,
            ids ?? (isEdgelessSelectionActive(current) ? (current?.elements ?? []) : []),
            padding,
          );
        },
      );
      editor.extensions.registerCleanup(command.dispose);
      editor.surfaces.registerEditorWrapper(
        /**
         * Renders the save control with this extension installation's padding.
         *
         * @param props - Edgeless surface children supplied by the registry.
         * @param props.children - Surface retained under the control.
         * @returns The configured save control and the surface.
         */
        ({ children }) => (
          <ElementScreenshotControl padding={padding}>{children}</ElementScreenshotControl>
        ),
        "edgeless",
      );
    },
  };
}
