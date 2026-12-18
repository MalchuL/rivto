/** Owns the editor's extension registrations, activation scopes, and mounted components. */
import { Listeners } from "@chulane/rivto-utils";
import type { ReactEditorApi } from "../../editor/types";
import { RevisionStore } from "../../internal-store";
import { releaseResources } from "../../utils/release-resources";
import { Activation } from "./activation";
import type { ExtensionMount, ExtensionsApi } from "./api";
import { SharedContributionRegistry } from "./shared-contributions";
import type {
  ExtensionComponent,
  ExtensionMountPosition,
  InstalledExtension,
  ReactEditorExtension,
  RegistrationDisposer,
} from "./types";

interface ExtensionRegistration {
  readonly extension: ReactEditorExtension;
  readonly requires: readonly string[];
  readonly owner: Activation | undefined;
  readonly unsubscribe: readonly RegistrationDisposer[];
  readonly dispose: RegistrationDisposer;
  activation?: Activation;
}

interface OptionalIntegration {
  readonly id: string;
  readonly owner: Activation | undefined;
  readonly connect: () => void | RegistrationDisposer;
  disposed: boolean;
  activation?: Activation;
}

/**
 * Owns functional extension setup and every React manager registration lifecycle.
 *
 * Extension mounting is intentionally mode-free. Surface-specific behavior uses
 * event conditions, while surface renderers and wrappers belong exclusively to
 * SurfaceManager.
 */
export class ExtensionManager implements ExtensionsApi {
  /** Shared contribution registrations owned by this editor. */
  readonly shared = new SharedContributionRegistry(this);
  private readonly store = new RevisionStore();
  private readonly extensions = new Map<string, ExtensionRegistration>();
  private readonly activationOrder = new Set<ExtensionRegistration>();
  private readonly providerListeners = new Listeners<Record<string, void>>();
  private readonly changedProviders = new Set<string>();
  private readonly retiringIds = new Set<string>();
  private readonly pendingStops = new Set<Activation>();
  private readonly registrations = new Set<RegistrationDisposer>();
  private readonly components: ExtensionMount[] = [];
  private nextMountId = 0;
  private capturing: Activation | undefined;
  private advancing = false;
  private releasing = 0;
  private shutdownPending = false;
  private destroyed = false;

  /**
   * Creates the mode-independent extension lifecycle owner.
   *
   * @param reactEditor - Owning React runtime supplied during extension setup.
   */
  constructor(private readonly reactEditor: ReactEditorApi) {}

  /**
   * Looks up a fully activated extension by its declared ID.
   *
   * During retirement the scope is unavailable to new consumers. A callback
   * already using that activation may release its captured resources before
   * the provider's own cleanup runs.
   *
   * @param id - Stable extension ID.
   * @returns The original typed extension object, or undefined when inactive.
   */
  getExtension<Id extends string>(id: Id): InstalledExtension<Id> | undefined {
    if (this.activeProvider(id)) {
      return this.extensions.get(id)?.extension as InstalledExtension<Id> | undefined;
    }
    return undefined;
  }

  /**
   * Lists the registration's requirements that cannot currently be used.
   *
   * @param id - Stable ID of the registration to inspect.
   * @returns Missing IDs in declaration order, or undefined for an unregistered ID.
   */
  getMissingRequirements(id: string): readonly string[] | undefined {
    return this.extensions
      .get(id)
      ?.requires.filter((requirement) => !this.activeProvider(requirement));
  }

  /**
   * Connects a callback to each activation of an optional provider.
   *
   * Setup owns the watch when one is running. Each connection owns its own
   * captured registrations and stops before either endpoint releases its resources.
   *
   * @param id - Stable ID of the optional provider.
   * @param connect - Callback given the active provider; may return synchronous cleanup.
   * @returns Idempotent disposer that removes the watch and releases its connection.
   * @throws If the editor is destroyed, initial connection fails, or disposal fails.
   */
  withExtension<Id extends string>(
    id: Id,
    connect: (provider: InstalledExtension<Id>) => void | RegistrationDisposer,
  ): RegistrationDisposer {
    this.assertActive();
    const integration: OptionalIntegration = {
      id,
      owner: this.capturing,
      disposed: false,
      connect: () => {
        const provider = this.getExtension(id);
        if (provider) {
          return connect(provider);
        }
      },
    };
    const unsubscribe = this.providerListeners.subscribe(id, () => this.connect(integration));
    const dispose = this.registerCleanup(() => {
      integration.disposed = true;
      unsubscribe();
      integration.activation?.stop(this.pendingStops);
      releaseResources([() => this.flushStops(), () => this.advance()], "Extension cleanup failed");
    });
    try {
      this.connect(integration);
      this.advance();
    } catch (error) {
      releaseResources([dispose, () => this.advance()], "Extension connection failed", [error]);
    }
    return dispose;
  }

  /**
   * Installs the creation-time extension list.
   *
   * Subsequent calls install additional unique extensions. Dynamic hosts should
   * prefer {@link install} so they receive a disposer. A missing requirement
   * leaves a reservation waiting across initialization and later installs.
   *
   * @param extensions - Ordered functional extensions with unique stable IDs.
   * @returns Each item has been registered and eligible setups have run.
   * @throws If registration or synchronous activation fails.
   */
  initialize(extensions: readonly ReactEditorExtension[]): void {
    this.assertActive();
    for (const extension of extensions) {
      this.install(extension);
    }
  }

  /**
   * Mounts extension UI beside the active surface.
   *
   * @param component - Headless behavior or visual overlay component.
   * @param position - Placement relative to the surface; defaults to before it.
   * @returns Idempotent disposer for this exact mount, even when the same
   * component is mounted multiple times.
   */
  mount(
    component: ExtensionComponent,
    position: ExtensionMountPosition = "beforeSurface",
  ): () => void {
    this.assertActive();
    const registration = Object.freeze({ id: this.nextMountId, component, position });
    this.nextMountId += 1;
    this.components.push(registration);
    const dispose = this.registerCleanup(() => {
      const index = this.components.indexOf(registration);
      if (index < 0) {
        return;
      }
      this.components.splice(index, 1);
      this.store.changed();
    });
    return this.store.publishRegistration(dispose, "Extension mount failed");
  }

  /**
   * Returns mounted components, optionally filtered by surface placement.
   *
   * @param position - When omitted, every mount is returned in declaration order.
   * @returns Defensive component list.
   */
  getComponents(position?: ExtensionMountPosition): readonly ExtensionComponent[] {
    return this.getMounts(position).map(({ component }) => component);
  }

  /**
   * Reads the current immutable mount records with identities intact.
   *
   * @param position - Optional placement filter. Omitting it includes every mount.
   * @returns A defensive list of mount records in registration order.
   */
  getMounts(position?: ExtensionMountPosition): readonly ExtensionMount[] {
    return this.components.filter((mount) => position === undefined || mount.position === position);
  }

  /**
   * Reads the extension runtime's observable revision.
   *
   * @returns Current revision number.
   */
  get revision(): number {
    return this.store.revision;
  }

  /**
   * Observes extension component registration changes.
   *
   * @param listener - Callback invoked when the observed state changes.
   * @returns A function that removes the listener.
   */
  subscribe(listener: () => void): () => void {
    return this.store.subscribe(listener);
  }

  /**
   * Gives a manager registration runtime and active-extension ownership.
   *
   * @param release - Exact underlying resource cleanup.
   * @returns Idempotent disposer safe for callers and repeated teardown.
   */
  registerCleanup(release: RegistrationDisposer): RegistrationDisposer {
    this.assertActive();
    let cleanup: RegistrationDisposer | undefined = release;
    const dispose = () => {
      const current = cleanup;
      if (!current) {
        return;
      }
      cleanup = undefined;
      this.registrations.delete(dispose);
      current();
    };
    this.registrations.add(dispose);
    this.capturing?.owned.push(dispose);
    return dispose;
  }

  /** Throws when a manager mutation is attempted after runtime destruction. */
  assertActive(): void {
    if (this.destroyed) {
      throw new Error("React editor is destroyed");
    }
  }

  /**
   * Stops activations in reverse setup order, releasing dependents before providers.
   *
   * Remaining runtime registrations are released in reverse registration order.
   * Each disposer runs independently. Errors are collected after cleanup. A stop
   * blocked by a running callback finishes when that callback returns.
   *
   * @returns Runnable cleanup has been attempted; repeated calls do nothing.
   * @throws The single cleanup failure, or AggregateError containing multiple failures.
   */
  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    const registrations = [
      ...[...this.activationOrder].reverse(),
      ...[...this.extensions.values()].reverse(),
    ];
    const errors: unknown[] = [];
    for (const registration of registrations) {
      try {
        this.unregister(registration);
      } catch (error) {
        errors.push(error);
      }
    }
    this.shutdownPending = true;
    releaseResources([() => this.flushStops()], "Extension cleanup failed", errors);
  }

  /**
   * Installs one extension with duplicate validation and partial rollback.
   *
   * Nested setup restores the parent's capture scope, and child installations
   * belong to their parent. Failed setup rolls back captured resources and frees
   * the ID for reuse, retaining the original error alongside rollback failures.
   * A replacement waits for the previous activation's cleanup to finish.
   *
   * @param extension - Functional extension with a unique stable ID and synchronous setup.
   * @returns Idempotent disposer that runs custom cleanup, then owned registrations.
   * @throws If inactive, the ID is empty or duplicate, requirements are malformed
   * or cyclic, setup fails or returns invalid cleanup, or rollback fails.
   * Multiple failures are reported together.
   */
  install<Id extends string>(
    extension: ReactEditorExtension<unknown, Id> & NoInfer<InstalledExtension<Id>>,
  ): () => void {
    this.assertActive();
    const { id, requires: requirements = [] } = extension;
    if (typeof id !== "string" || !id.trim()) {
      throw new Error("React extension ID is required");
    }
    if (this.extensions.has(id)) {
      throw new Error(`React extension ${id} is already registered`);
    }
    if (
      !Array.isArray(requirements) ||
      [...requirements].some(
        (requirement) => typeof requirement !== "string" || !requirement.trim(),
      )
    ) {
      throw new TypeError(`React extension ${id} requires an array of nonempty extension IDs`);
    }
    const requires = [...new Set(requirements)];
    this.assertAcyclic(id, requires);
    const dispose = this.createDisposer(id);
    const registration: ExtensionRegistration = {
      extension,
      requires,
      owner: this.capturing,
      unsubscribe: requires.map((requirement) =>
        this.providerListeners.subscribe(requirement, () => this.activate(registration)),
      ),
      dispose,
    };
    this.extensions.set(id, registration);
    this.capturing?.owned.push(dispose);
    try {
      this.activate(registration);
      this.advance();
    } catch (error) {
      releaseResources(
        [() => this.unregister(registration), () => this.advance()],
        "Extension setup failed",
        [error],
      );
    }
    return dispose;
  }

  /**
   * Creates the ID-bound handle that only releases its own registration.
   *
   * The handle can outlive removal and ID reuse without retaining the retired
   * registration or its setup callback.
   *
   * @param id - Stable ID reserved by an installation.
   * @returns Idempotent disposer that checks registration identity before releasing it.
   * @throws If cleanup or a reentrant activation fails.
   */
  private createDisposer(id: string): RegistrationDisposer {
    const dispose = () => {
      const registration = this.extensions.get(id);
      if (registration?.dispose !== dispose) {
        return;
      }
      releaseResources(
        [() => this.unregister(registration), () => this.advance()],
        "Extension cleanup failed",
      );
    };
    return dispose;
  }

  /**
   * Finds the scope of a fully activated provider available to new consumers.
   *
   * @param id - Stable extension ID.
   * @returns The provider scope, or undefined during setup, waiting, teardown, or shutdown.
   */
  private activeProvider(id: string): Activation | undefined {
    const activation = this.extensions.get(id)?.activation;
    if (!this.destroyed && activation && !activation.running && !activation.stopping) {
      return activation;
    }
  }

  /**
   * Rejects a cycle closed by a newly reserved ID, including existing waiting registrations.
   *
   * @param id - ID about to be reserved.
   * @param requires - Direct requirements of the prospective registration.
   * @returns No path from the new registration's requirements reaches its ID.
   * @throws If any reachable requirement points back to the new ID.
   */
  private assertAcyclic(id: string, requires: readonly string[]): void {
    const pending = [id];
    const previous = new Map<string, string>();
    for (const current of pending) {
      const requirements = current === id ? requires : this.extensions.get(current)?.requires;
      for (const requirement of requirements ?? []) {
        if (requirement === id) {
          const cycle = [id, current];
          for (
            let parent = previous.get(current);
            parent !== undefined;
            parent = previous.get(parent)
          ) {
            cycle.push(parent);
          }
          throw new Error(`React extension dependency cycle: ${cycle.reverse().join(" -> ")}`);
        }
        if (!previous.has(requirement)) {
          previous.set(requirement, current);
          pending.push(requirement);
        }
      }
    }
  }

  /**
   * Removes an ID reservation and stops its current activation and dependent activations.
   *
   * @param registration - Exact installation to release, even if the ID has since been reused.
   * @returns The registration is gone, with cleanup completed or queued behind running callbacks.
   * @throws Cleanup failures from the stops completed in this call.
   */
  private unregister(registration: ExtensionRegistration): void {
    const { id } = registration.extension;
    if (this.extensions.get(id) !== registration) {
      return;
    }
    this.extensions.delete(id);
    this.changedProviders.delete(id);
    for (const unsubscribe of registration.unsubscribe) {
      unsubscribe();
    }
    if (registration.activation) {
      this.retiringIds.add(id);
      registration.activation.stop(this.pendingStops);
    }
    this.flushStops();
  }

  /**
   * Starts a waiting registration if all required activations are available.
   *
   * @param registration - Waiting extension to check against live providers.
   * @returns A ready registration has completed setup and published its provider ID.
   * @throws If setup or its rollback fails. The failed registration is removed.
   */
  private activate(registration: ExtensionRegistration): void {
    const { id } = registration.extension;
    if (
      this.destroyed ||
      registration.activation ||
      registration.owner?.stopping ||
      this.retiringIds.has(id) ||
      this.extensions.get(id) !== registration
    ) {
      return;
    }
    const providers: Activation[] = [];
    for (const requirement of registration.requires) {
      const provider = this.activeProvider(requirement);
      if (!provider) {
        return;
      }
      providers.push(provider);
    }
    const activation = new Activation(
      providers,
      () => {
        this.activationOrder.delete(registration);
        registration.activation = undefined;
        if (this.retiringIds.delete(id) && this.extensions.has(id)) {
          this.changedProviders.add(id);
        }
      },
      registration.owner,
    );
    registration.activation = activation;
    try {
      this.runSetup(activation, () => registration.extension.setup(this.reactEditor), "setup");
      this.flushStops();
    } catch (error) {
      releaseResources(
        [() => this.unregister(registration), () => this.flushStops()],
        "Extension setup failed",
        [error],
      );
    }
    if (registration.activation === activation && !activation.stopping) {
      this.activationOrder.add(registration);
      this.changedProviders.add(id);
    }
  }

  /**
   * Starts one optional integration against the currently active provider.
   *
   * @param integration - The registered watch, with its optional owning activation.
   * @returns An eligible watch has acquired a scope for this provider activation.
   * @throws If connection or rollback fails. The current connection is released.
   */
  private connect(integration: OptionalIntegration): void {
    const { owner } = integration;
    const provider = this.activeProvider(integration.id);
    if (integration.disposed || integration.activation || owner?.stopping || !provider) {
      return;
    }
    const providers = owner && owner !== provider ? [provider, owner] : [provider];
    const activation = new Activation(
      providers,
      () => {
        integration.activation = undefined;
      },
      owner,
    );
    integration.activation = activation;
    try {
      this.runSetup(activation, integration.connect, "connection");
      this.flushStops();
    } catch (error) {
      activation.stop(this.pendingStops);
      releaseResources([() => this.flushStops()], "Extension connection failed", [error]);
    }
  }

  /**
   * Activates newly unblocked extensions and connections after a lifecycle change.
   *
   * During notification a nested install can run its own setup synchronously.
   * The outer notification pass owns queued work and any errors it produces.
   *
   * @returns Only replacements and registrations observing a newly active provider
   * have been visited. Retirement finishes before the replacement activates.
   * @throws Setup and connection failures after notification and rollback are attempted.
   */
  private advance(): void {
    if (this.advancing) {
      return;
    }
    this.advancing = true;
    const errors: unknown[] = [];
    try {
      for (const id of this.changedProviders) {
        if (this.destroyed || this.pendingStops.size || this.releasing) {
          break;
        }
        this.changedProviders.delete(id);
        try {
          this.providerAvailable(id);
        } catch (error) {
          errors.push(error);
        }
      }
    } finally {
      this.advancing = false;
    }
    releaseResources([], "Extension activation failed", errors);
  }

  /**
   * Starts a reserved replacement or notifies the observers of a live provider.
   *
   * A callback can remove or replace the provider. Remaining callbacks for that
   * generation are skipped and the replacement gets its own notification.
   *
   * @param id - Provider ID whose activation or retiring predecessor just finished.
   * @returns Eligible callbacks for the current provider have been attempted.
   * @throws The setup or connection failure, or AggregateError for multiple failures.
   */
  private providerAvailable(id: string): void {
    const registration = this.extensions.get(id);
    if (registration && !registration.activation) {
      this.activate(registration);
      return;
    }
    const provider = this.activeProvider(id);
    if (!provider) {
      return;
    }
    const notify = this.providerListeners.snapshot(id).map((listener) => () => {
      if (provider === this.activeProvider(id)) {
        listener();
      }
    });
    releaseResources(notify, "Extension activation failed");
  }

  /**
   * Captures registrations in a nested callback and restores the previous ownership scope.
   *
   * Stops requested by the callback wait for its returned cleanup before releasing the scope.
   *
   * @param activation - Scope that owns synchronous registrations made by this callback.
   * @param setup - User callback invoked synchronously.
   * @param kind - Name of the callback contract used in invalid-return errors.
   * @returns Setup has returned and its cleanup, if supplied, is available to queued stops.
   * @throws A setup failure or an invalid cleanup result.
   */
  private runSetup(
    activation: Activation,
    setup: () => void | RegistrationDisposer,
    kind: "setup" | "connection",
  ): void {
    const parent = this.capturing;
    this.capturing = activation;
    try {
      const cleanup = setup();
      if (cleanup !== undefined && typeof cleanup !== "function") {
        throw new TypeError(`React extension ${kind} must return synchronous cleanup or undefined`);
      }
      activation.cleanup = cleanup;
    } finally {
      this.capturing = parent;
      activation.finishSetup();
    }
  }

  /**
   * Releases queued activation scopes once their callbacks and dependents have finished.
   *
   * Tear-down callbacks run outside ambient setup ownership. Replacement installs may
   * happen during cleanup; suspended registrations wait until all queued cleanup finishes.
   *
   * @returns All unblocked cleanup has been attempted, including final runtime cleanup at shutdown.
   * @throws The cleanup failure, or AggregateError containing multiple failures.
   */
  private flushStops(): void {
    if (!this.pendingStops.size && !this.shutdownPending) {
      return;
    }
    const parent = this.capturing;
    this.capturing = undefined;
    this.releasing += 1;
    const errors: unknown[] = [];
    try {
      for (const activation of this.pendingStops) {
        if (activation.running || activation.dependents.size) {
          continue;
        }
        this.pendingStops.delete(activation);
        try {
          activation.release();
        } catch (error) {
          errors.push(error);
        }
      }
      if (this.shutdownPending && !this.pendingStops.size && this.releasing === 1) {
        this.shutdownPending = false;
        try {
          releaseResources([...this.registrations].reverse(), "Extension cleanup failed");
        } catch (error) {
          errors.push(error);
        } finally {
          this.components.length = 0;
          this.store.clear();
        }
      }
    } finally {
      this.releasing -= 1;
      this.capturing = parent;
    }
    releaseResources([], "Extension cleanup failed", errors);
  }
}
