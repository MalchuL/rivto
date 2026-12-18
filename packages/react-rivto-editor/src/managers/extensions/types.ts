import type { ComponentType } from "react";
import type { ReactEditorApi } from "../../editor/types";
import type { FileReactEditorExtension } from "../../extensions/file/file";

/** Idempotent ownership handle returned by every manager registration. */
export type RegistrationDisposer = () => void;

/** Headless or visual component mounted by a functional extension. */
export type ExtensionComponent = ComponentType;

/** Explicit EditorPanel placement relative to the active surface. */
export type ExtensionMountPosition = "beforeSurface" | "afterSurface";

/** Active extension types keyed by ID. Extension packages may augment this interface. */
export interface InstalledExtensions {
  /** File extension and its configured provider. */
  readonly file: FileReactEditorExtension;
}

/** Resolves the declared extension type, with the base contract for undeclared IDs. */
export type InstalledExtension<Id extends string> = Id extends keyof InstalledExtensions
  ? InstalledExtensions[Id]
  : ReactEditorExtension;

/** Functional extension activated synchronously when its requirements are active. */
export interface ReactEditorExtension<Fields = unknown, Id extends string = string> {
  /** Stable identity used to reject duplicate installation. */
  readonly id: Id;
  /** Extension IDs that must be active before setup can run. */
  readonly requires?: readonly string[];
  /** Extension-specific values and operations available during activation. */
  readonly fields?: Fields;
  /**
   * Registers behavior through the complete public React runtime.
   *
   * Setup runs again when a suspended registration regains its requirements.
   * Registrations made synchronously in this callback belong to this activation.
   *
   * @param reactEditor - Runtime and public managers available to the extension.
   * @returns Optional cleanup for resources not owned by a React manager.
   * @throws A setup failure aborts activation and releases captured registrations.
   */
  setup(reactEditor: ReactEditorApi): void | (() => void);
}

/** Owns registrations and rejects new work after extension teardown begins. */
export interface RegistrationOwner {
  /** Retains cleanup and returns an idempotent disposer. */
  registerCleanup(release: RegistrationDisposer): RegistrationDisposer;
  /** Throws when the owner has started destruction. */
  assertActive(): void;
}
