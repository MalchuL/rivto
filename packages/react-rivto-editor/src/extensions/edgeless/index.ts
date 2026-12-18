import { edgelessVisualsExtension } from "./visuals/extension";
import type { EdgelessVisualsOptions } from "./visuals/types";
/**
 * Optional edgeless surface and interaction extension catalog.
 *
 * Edgeless behavior lives outside the standard page preset so hosts opt into
 * canvas rendering and interactions explicitly. These extensions may consume
 * built-in selection and clipboard foundations; built-ins never depend back on
 * this folder.
 *
 * @module
 */
import type { ReactEditorExtension } from "../../managers";
import type { EdgelessSurfaceOptions } from "../../surfaces/edgeless";
import { registerEdgelessDeletion } from "./edgeless-deletion";
import { registerEdgelessMovement } from "./edgeless-movement";
import { installEdgelessRuntime } from "../built-ins/selection/edgeless-runtime";
import { EdgelessInteractionOverlay } from "./edgeless-selection";
import { TransformControls } from "./edgeless-transform";
import { EdgelessSurfaceRegistration } from "../../surfaces/edgeless/register";

/** @returns The built-in positioned-card surface. */
export function edgelessSurfaceExtension(
  options: EdgelessSurfaceOptions = {},
): ReactEditorExtension {
  return {
    id: "surface.edgeless",
    setup: (reactEditor) => new EdgelessSurfaceRegistration(reactEditor, options).dispose,
  };
}

/** @returns Root-card click, toggle, and rectangle selection in edgeless mode. */
export function edgelessSelectionExtension(): ReactEditorExtension {
  return {
    id: "selection.edgeless",
    /**
     * Installs the shared adapter provider and mounts selection behavior in each panel.
     *
     * @param reactEditor - Editor that owns selection registration and its cleanup.
     * @returns Selection interaction is available to the editor's canvas panels.
     * @throws If adapter installation or mounting fails.
     */
    setup(reactEditor) {
      const { extensions } = reactEditor;
      extensions.registerCleanup(installEdgelessRuntime(reactEditor));
      extensions.mount(EdgelessInteractionOverlay);
    },
  };
}

/**
 * Creates keyboard deletion for canvas objects and structural block selections.
 *
 * @returns The Backspace/Delete extension, active while canvas selection is installed.
 */
export function edgelessDeletionExtension(): ReactEditorExtension {
  return {
    id: "selection.edgeless-delete",
    requires: ["selection.edgeless"],
    setup: registerEdgelessDeletion,
  };
}

/**
 * Creates one- or ten-pixel keyboard movement of selected canvas roots.
 *
 * @returns The movement extension, active while canvas selection is installed.
 */
export function edgelessMovementExtension(): ReactEditorExtension {
  return {
    id: "movement.edgeless",
    requires: ["selection.edgeless"],
    setup: registerEdgelessMovement,
  };
}

/**
 * Installs Moveable dragging, snapping, resize, and rotation for selected HTML elements.
 * Handles are mounted per view; the editor retains selection, connector previews, and undo.
 *
 * @returns The optional edgeless transform extension, active while canvas selection is installed.
 */
export function edgelessTransformExtension(): ReactEditorExtension {
  return {
    id: "transform.edgeless",
    requires: ["selection.edgeless"],
    /**
     * Registers the transform controls rendered by each mounted canvas.
     *
     * @param reactEditor - Editor whose extension manager owns the visual mount.
     * @returns The mount is active until this extension's activation ends.
     * @throws If the extension manager cannot register the mount.
     */
    setup(reactEditor) {
      reactEditor.extensions.mount(TransformControls);
    },
  };
}

/** Options for the complete opt-in edgeless interaction preset. */
export interface EdgelessPresetOptions {
  /** Built-in figures and standard creation/property UI; toolbar can be disabled here. */
  readonly visuals?: EdgelessVisualsOptions;
  /** Host-owned edgeless viewport settings. */
  readonly surface?: EdgelessSurfaceOptions;
}

/**
 * Creates the complete edgeless surface and block-interaction preset.
 *
 * Visual objects and their standard UI are installed by this preset. Individual
 * interaction extensions remain available for hosts composing a custom editor.
 *
 * @param options - Optional surface configuration.
 * @returns Edgeless extensions in their default registration order.
 */
export function edgelessPreset(
  options: EdgelessPresetOptions = {},
): readonly ReactEditorExtension[] {
  return [
    edgelessSurfaceExtension(options.surface),
    edgelessSelectionExtension(),
    edgelessTransformExtension(),
    edgelessDeletionExtension(),
    edgelessMovementExtension(),
    edgelessVisualsExtension(options.visuals),
  ];
}

export * from "./visuals";

export { useEdgelessElementStyle } from "../../hooks/elements/use-edgeless-element-style";
