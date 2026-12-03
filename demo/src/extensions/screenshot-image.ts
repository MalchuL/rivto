import type { ReactPanelApi } from "@chulane/rivto-react";
import { flushSync } from "react-dom";

const MAX_SCREENSHOT_SIDE = 8192;
const MAX_SCREENSHOT_PIXELS = 16 * 1024 * 1024;

/** Configuration shared by the demo screenshot extensions. */
export interface ScreenshotOptions {
  /** Background padding on each edge, in whole image pixels. Defaults to 8. */
  readonly padding?: number;
}

/**
 * Resolves the per-edge padding for a screenshot extension.
 *
 * @param options - Extension configuration, with 8 pixels when padding is omitted.
 * @returns The validated nonnegative number of pixels on each edge.
 * @throws If padding is negative, fractional, or outside the safe integer range.
 */
export function getScreenshotPadding({ padding = 8 }: ScreenshotOptions): number {
  if (!Number.isSafeInteger(padding) || padding < 0) {
    throw new RangeError("Screenshot padding must be a nonnegative whole number of pixels.");
  }
  return padding;
}

/** A rendered object and its placement in the PNG in unzoomed CSS pixels. */
export interface ScreenshotTarget {
  readonly node: HTMLElement;
  readonly width: number;
  readonly height: number;
  readonly centerX: number;
  readonly centerY: number;
  /** Clockwise rotation around the output center, in radians. */
  readonly angle?: number;
}

/**
 * Validates the optional array of IDs accepted by the screenshot commands.
 *
 * @param payload - Runtime command argument supplied by the caller.
 * @returns IDs in caller order, or undefined to use the current selection.
 * @throws If the supplied argument is not an array of nonempty strings.
 */
export function readScreenshotIds(payload: unknown): readonly string[] | undefined {
  if (
    payload !== undefined &&
    (!Array.isArray(payload) || ![...payload].every((id) => typeof id === "string" && id.length))
  ) {
    throw new TypeError("Pass an array of IDs to capture.");
  }
  return payload;
}

/** Selection operations borrowed from the occurrence that provided the targets. */
type ScreenshotSelection = Pick<ReactPanelApi["selection"], "snapshot" | "clear">;

/**
 * Renders the supplied DOM objects and composites them in paint order.
 *
 * The image is filled with the editor background and bounded before allocation.
 * The cloned nodes use local size and position. The canvas applies each supplied
 * placement and rotation while painting. The selection owned by the invoking
 * occurrence is cleared before reading computed styles.
 *
 * @param root - Mounted editor from which to read the background and owner document.
 * @param width - Content width in CSS pixels before padding.
 * @param height - Content height in CSS pixels before padding.
 * @param targets - Placed objects, with later targets painted above earlier ones.
 * @param selection - Selection of the occurrence supplying the targets. A selection
 * owned by another occurrence is left alone.
 * @param padding - Validated background padding on each edge in image pixels.
 * @returns A promise resolving to the encoded PNG bytes.
 * @throws If the image exceeds the canvas budget or rendering or encoding fails.
 */
export async function renderScreenshot(
  root: HTMLElement,
  width: number,
  height: number,
  targets: readonly ScreenshotTarget[],
  selection: ScreenshotSelection,
  padding: number,
): Promise<Blob> {
  const imageWidth = width + 2 * padding;
  const imageHeight = height + 2 * padding;
  if (
    Math.max(imageWidth, imageHeight) > MAX_SCREENSHOT_SIDE ||
    imageWidth * imageHeight > MAX_SCREENSHOT_PIXELS
  ) {
    throw new Error("Screenshot is too large. Capture fewer items or reduce screenshot padding.");
  }
  const canvas = root.ownerDocument.createElement("canvas");
  canvas.width = imageWidth;
  canvas.height = imageHeight;
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("The browser could not create a screenshot canvas.");
  }
  context.fillStyle =
    getComputedStyle(root).getPropertyValue("--rivto-background").trim() || "#fff";
  context.fillRect(0, 0, imageWidth, imageHeight);

  const { toCanvas } = await import("html-to-image");
  if (selection.snapshot()) {
    // The DOM clone reads computed styles, so commit React's deselection before cloning.
    flushSync(() => selection.clear());
  }
  context.translate(padding, padding);
  for (const target of targets) {
    const image = await toCanvas(target.node, {
      width: target.width,
      height: target.height,
      pixelRatio: 1,
      style: {
        boxSizing: "border-box",
        contentVisibility: "visible",
        left: "0",
        top: "0",
        transform: "none",
      },
      filter: (node) =>
        !(node instanceof Element && node.hasAttribute("data-edgeless-connector-endpoint")),
    });
    context.save();
    context.translate(target.centerX, target.centerY);
    context.rotate(target.angle ?? 0);
    context.drawImage(image, -target.width / 2, -target.height / 2);
    context.restore();
  }

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error("The browser could not encode the screenshot."));
      }
    }, "image/png");
  });
}

/**
 * Saves a PNG in the browser-selected destination, with a download fallback.
 *
 * Call during a user gesture to allow the native picker to open. Cancelling
 * the picker leaves capture unstarted.
 *
 * @param filename - Suggested PNG basename.
 * @param capture - Callback producing the PNG after the destination is chosen.
 * @returns A promise resolving after the file is written, the download is requested, or the picker is cancelled.
 * @throws If file selection, capture, or writing fails.
 */
export async function saveScreenshot(
  filename: string,
  capture: () => Promise<Blob>,
): Promise<void> {
  const browser = window as Window & {
    showSaveFilePicker?: (options: {
      suggestedName: string;
      types: { description: string; accept: Record<string, string[]> }[];
    }) => Promise<FileSystemFileHandle>;
  };
  if (browser.showSaveFilePicker) {
    let file: FileSystemFileHandle;
    try {
      file = await browser.showSaveFilePicker({
        suggestedName: filename,
        types: [{ description: "PNG image", accept: { "image/png": [".png"] } }],
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        return;
      }
      throw error;
    }
    const blob = await capture();
    await blob.stream().pipeTo(await file.createWritable());
    return;
  }

  const url = URL.createObjectURL(await capture());
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  try {
    link.click();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
}
