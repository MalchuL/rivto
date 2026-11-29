/** @jest-environment jsdom */
import { act, forwardRef, useImperativeHandle } from "react";
import { createRoot, type Root } from "react-dom/client";
import { jest } from "@jest/globals";
import { Canvas } from "../core/canvas";
import type { CanvasControlsAdapter } from "../types/controls";

const controlBox = document.createElement("div");
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

jest.unstable_mockModule("react-moveable", () => ({
  default: forwardRef(function TestMoveable(_props, ref) {
    useImperativeHandle(ref, () => ({
      dragStart: jest.fn(),
      getControlBoxElement: () => controlBox,
      isDragging: () => false,
      stop: jest.fn(),
      updateRect: jest.fn(),
    }));
    return null;
  }),
}));

const { CanvasTransformControls } = await import("./transform-controls");

/** Minimal consumer used to mount the real controls lifecycle. */
const adapter: CanvasControlsAdapter = {
  begin: () => false,
  finish: () => undefined,
  getTargetIds: () => [],
  getTargets: () => [],
  isMoving: () => false,
  previewControls: () => undefined,
  previewMove: () => undefined,
  registerControls: () => () => undefined,
  targetId: () => "",
};

test("captures a control pointer whose target belongs to another document", () => {
  const canvas = new Canvas();
  const plane = document.createElement("div");
  const host = document.createElement("div");
  const frame = document.createElement("iframe");
  document.body.append(plane, host);
  let root: Root | undefined;
  let pointerListener: EventListenerOrEventListenerObject | undefined;
  const addEventListener = jest
    .spyOn(controlBox, "addEventListener")
    .mockImplementation((type, listener) => {
      if (type === "pointerdown") {
        pointerListener = listener;
      }
    });
  try {
    act(() => {
      root = createRoot(host);
      root.render(<CanvasTransformControls canvas={canvas} plane={plane} adapter={adapter} />);
    });
    document.body.append(frame);
    const target = frame.contentDocument!.createElement("button");
    const setPointerCapture = jest.fn();
    target.setPointerCapture = setPointerCapture;
    const event = {
      button: 0,
      isPrimary: true,
      isTrusted: true,
      pointerId: 7,
      target,
    } as unknown as PointerEvent;
    if (typeof pointerListener === "function") {
      pointerListener(event);
    } else {
      pointerListener?.handleEvent(event);
    }
    expect(setPointerCapture).toHaveBeenCalledWith(7);
  } finally {
    act(() => root?.unmount());
    addEventListener.mockRestore();
    frame.remove();
    host.remove();
    plane.remove();
    canvas.dispose();
  }
});
