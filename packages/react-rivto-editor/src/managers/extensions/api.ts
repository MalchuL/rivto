import type { SharedParametersApi } from "./shared-parameters";
import type {
  ExtensionComponent,
  ExtensionMountPosition,
  InstalledExtension,
  ReactEditorExtension,
} from "./types";

/** One occurrence of an extension component mounted beside the surface. */
export interface ExtensionMount {
  /** Editor-local identity, fixed for the lifetime of this mount. */
  readonly id: number;
  /** Component rendered for this mount. */
  readonly component: ExtensionComponent;
  /** Placement relative to the surface content. */
  readonly position: ExtensionMountPosition;
}

/** Extension installation, mounted components, and revision subscriptions. */
export interface ExtensionsApi {
  /** Editor-local claims and subscriptions for independently contributed values. */
  readonly shared: SharedParametersApi;
  /**
   * Looks up the original extension object after successful activation.
   *
   * A retiring activation becomes unavailable when teardown is scheduled.
   * A previously captured provider stays usable by cleanup until its teardown runs.
   *
   * @param id - Stable ID of the extension to read.
   * @returns The active extension, or undefined while absent, waiting, or being torn down.
   */
  getExtension<Id extends string>(id: Id): InstalledExtension<Id> | undefined;
  /**
   * Reads the inactive requirements for a registered extension.
   *
   * @param id - Stable ID of the registration to inspect.
   * @returns Missing IDs in declaration order, an empty array when all requirements
   * are active, or undefined when the extension is unregistered.
   */
  getMissingRequirements(id: string): readonly string[] | undefined;
  /**
   * Connects to an optional extension whenever it becomes active.
   *
   * Setup owns the watch when called synchronously from setup or another connection.
   * Outside those callbacks the caller owns the returned disposer. Each connection owns
   * registrations made during its callback. Its cleanup runs before either endpoint
   * releases its own resources. A surviving watch reconnects when the provider returns.
   *
   * @param id - Stable ID of the optional provider.
   * @param connect - Synchronous callback given the active provider. It may return
   * cleanup for resources outside manager registration.
   * @returns Idempotent disposer that removes the watch and releases its connection.
   * @throws If the editor is destroyed, initial connection fails, or disposal fails.
   */
  withExtension<Id extends string>(
    id: Id,
    connect: (provider: InstalledExtension<Id>) => void | (() => void),
  ): () => void;
  /**
   * Adds cleanup to the runtime and, during setup, to the active extension.
   * Extension cleanup runs before its registrations; remaining registrations
   * are released in reverse order when the manager is destroyed.
   * @param release - Synchronous cleanup for this exact resource registration.
   * @returns Idempotent disposer that runs cleanup and removes the registration.
   * @throws If manager destruction has started, or if the returned disposer's cleanup fails.
   */
  registerCleanup(release: () => void): () => void;
  /**
   * Mounts an extension component at the requested editor position.
   *
   * @param component - Extension component to mount.
   * @param position - Extension mount position; defaults to beforeSurface.
   * @returns Owned cleanup that unmounts the component.
   */
  mount(component: ExtensionComponent, position?: ExtensionMountPosition): () => void;
  /**
   * Reads mounted extension components, optionally filtered by their surface position.
   *
   * @param position - Extension mount position to filter; omitted values include every mount.
   * @returns A defensive list of components in registration order for the requested scope.
   */
  getComponents(position?: ExtensionMountPosition): readonly ExtensionComponent[];
  /**
   * Reads mount occurrences in registration order for React reconciliation.
   *
   * Duplicate registrations of the same component have independent IDs. Disposing
   * one occurrence leaves all surviving IDs intact.
   *
   * @param position - Optional placement filter. Omitting it includes every mount.
   * @returns A defensive list of the current immutable mount records.
   */
  getMounts(position?: ExtensionMountPosition): readonly ExtensionMount[];
  /**
   * Reserves an extension ID and activates the extension when its requirements are active.
   *
   * Setup is synchronous. Registrations and nested installations created during
   * setup belong to that activation; failed setup rolls them back and unregisters
   * the extension. Losing a requirement suspends the activation until the provider
   * returns. Removal releases hard dependents and optional connections before custom
   * cleanup, then captured resources, attempting all releases despite failures.
   *
   * A reentrant replacement reserves the ID immediately and waits for the old
   * activation's cleanup. A replacement installed by a stopping callback belongs
   * to that callback, which can release the replacement before it becomes active.
   * Literal IDs are checked against InstalledExtensions. A value whose ID was
   * widened to string relies on the caller to supply its declared fields.
   *
   * @param extension - Unique nonempty identity and synchronous setup callback.
   * @returns Idempotent disposer; the installation ID is released before cleanup runs.
   * @throws If inactive, the ID is invalid or duplicate, requirements are malformed
   * or form a cycle, setup returns invalid cleanup, or activation/rollback fails.
   * Removal throws cleanup failures; multiple failures are aggregated.
   */
  install<Id extends string>(
    extension: ReactEditorExtension<unknown, Id> & NoInfer<InstalledExtension<Id>>,
  ): () => void;
  readonly revision: number;
  /**
   * Observes extension component mount changes.
   *
   * @param listener - Callback invoked when the observed state changes.
   * @returns A function that removes the listener.
   */
  subscribe(listener: () => void): () => void;
}
