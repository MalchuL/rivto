import { getSelectedBlockIds } from "@chulane/rivto";
import type { ReactEditorExtension, ReactPanelApi } from "@chulane/rivto-react";
import { CameraIcon } from "lucide-react";
import { PanelDOM } from "../../../packages/react-rivto-editor/src/panels/panel-dom";
import {
  getScreenshotPadding,
  readScreenshotIds,
  renderScreenshot,
  saveScreenshot,
  type ScreenshotOptions,
} from "./screenshot-image";

const SCREENSHOT_COMMAND = "demo.blocks.screenshot";
const SCREENSHOT_FILENAME = "rivto-blocks.png";

/**
 * Composes the requested rendered block subtrees into one PNG.
 *
 * Separate subtrees are stacked in the requested order at their unzoomed layout
 * size with the root list's resolved block gap between them. Duplicate blocks
 * and descendants of another target render once. The invoking panel's selection
 * is cleared before the screenshot is rendered.
 *
 * @param panel - Mounted occurrence that owns the target block elements.
 * @param blockIds - Nonempty list of IDs currently rendered in that occurrence.
 * @param padding - Background padding on each image edge, in pixels.
 * @returns A promise resolving to the encoded PNG bytes as a Blob.
 * @throws If a block is unmounted or has no layout size, the image is too large,
 * or the browser cannot render or encode the PNG.
 */
async function captureBlocks(
  panel: Pick<ReactPanelApi, "getRoot" | "selection">,
  blockIds: readonly string[],
  padding: number,
): Promise<Blob> {
  const root = panel.getRoot();
  if (!root?.isConnected || !blockIds.length) {
    throw new Error("Select at least one rendered block to capture.");
  }

  const { targets, width, height } = measureBlocks(root, blockIds);
  return renderScreenshot(root, width, height, targets, panel.selection, padding);
}

/**
 * Resolves the mounted targets and measures the stacked output.
 *
 * The first rendered target's root list supplies the CSS row gap for the export.
 * Pixel gaps are rounded to whole pixels. A gap without a resolved pixel value
 * contributes no spacing.
 *
 * @param root - Mounted DOM root of the invoking panel.
 * @param blockIds - Nonempty list of block IDs in output order.
 * @returns Measured subtree roots and the stacked image dimensions in CSS pixels.
 * @throws If a requested block has no rendered size.
 */
function measureBlocks(root: HTMLElement, blockIds: readonly string[]) {
  const panelDOM = new PanelDOM(root);
  const blocks = [...new Set(blockIds)].map((id) => {
    const node = panelDOM.findBlock(id);
    if (!node?.offsetWidth || !node.offsetHeight) {
      throw new Error(`Block "${id}" is not rendered in this panel.`);
    }
    return { node, width: node.offsetWidth, height: node.offsetHeight };
  });
  const targets = blocks.filter(({ node }) =>
    blocks.every((other) => other.node === node || !other.node.contains(node)),
  );
  const width = Math.max(...targets.map((target) => target.width));
  const list = targets.length > 1 ? targets[0]?.node.closest("[data-block-root-list]") : null;
  const rowGap = list ? getComputedStyle(list).rowGap : "";
  const gap = rowGap.endsWith("px") ? Math.round(Number.parseFloat(rowGap)) : 0;
  let height = 0;
  const positioned = targets.map((target, index) => {
    if (index > 0) {
      height += gap;
    }
    const centerY = height + target.height / 2;
    height += target.height;
    return { ...target, centerX: target.width / 2, centerY };
  });
  return { targets: positioned, width, height };
}

/**
 * Creates the demo block screenshot extension with its PNG export settings.
 *
 * @param options - Options shared by the command and save action for this installation.
 * @returns Extension that uses the configured padding, or 8 pixels on each edge by default.
 * @throws If the padding is invalid.
 */
export function blockScreenshotExtension(options: ScreenshotOptions = {}): ReactEditorExtension {
  const padding = getScreenshotPadding(options);
  return {
    id: "demo.block-screenshot",
    /**
     * Installs a programmatic PNG command and a browser save action.
     *
     * @param editor - Demo runtime owning the command registry and rendered panels.
     * @returns After registering both actions with extension-owned cleanup.
     * @throws If the command or menu entry cannot be registered.
     */
    setup(editor) {
      const command = editor.commands.register(
        SCREENSHOT_COMMAND,
        /**
         * Resolves targets in the active panel, or the default panel before activation.
         *
         * @param payload - Optional array of rendered block IDs. Omit to use the panel selection.
         * @returns A promise resolving to a PNG Blob.
         * @throws If the payload is invalid, no panel is mounted, or capture fails.
         */
        async (payload) => {
          const blockIds = readScreenshotIds(payload);
          const panel = editor.panels.getActive() ?? editor.panels.getDefault();
          if (!panel) {
            throw new Error("Open an editor panel before capturing blocks.");
          }
          if (blockIds) {
            return captureBlocks(panel, blockIds, padding);
          }
          const selection = panel.selection.get();
          return captureBlocks(panel, selection ? getSelectedBlockIds(selection) : [], padding);
        },
      );
      editor.extensions.registerCleanup(command.dispose);
      editor.blockContextMenu.register({
        id: SCREENSHOT_COMMAND,
        title: "Save block screenshot…",
        icon: CameraIcon,
        order: 90,
        /**
         * Saves a PNG for the captured menu targets and shows any failure.
         *
         * @param context - Invoking panel and captured block roots.
         * @returns A promise resolving after saving, cancellation, or error reporting.
         */
        async execute({ reactPanel, rootIds }) {
          try {
            await saveScreenshot(SCREENSHOT_FILENAME, () =>
              captureBlocks(reactPanel, rootIds, padding),
            );
          } catch (error) {
            window.alert(error instanceof Error ? error.message : String(error));
          }
        },
      });
    },
  };
}
