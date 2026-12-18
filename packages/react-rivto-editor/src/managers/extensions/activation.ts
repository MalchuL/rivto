/** Tracks one callback's activation, its owned resources, and live dependencies. */
import { releaseResources } from "../../utils/release-resources";
import type { RegistrationDisposer } from "./types";

export class Activation {
  readonly owned: RegistrationDisposer[] = [];
  readonly dependents = new Set<Activation>();
  private readonly capturingAncestors: Activation[] = [];
  cleanup: void | RegistrationDisposer = undefined;
  running = true;
  stopping = false;

  /**
   * Links an activation to the scopes it needs to keep alive.
   *
   * @param providers - Scopes that must finish after this activation.
   * @param unlink - Removes this activation from its registration when cleanup finishes.
   * @param owner - Scope that captured the registration for this activation, if any.
   */
  constructor(
    private providers: readonly Activation[],
    private unlink: RegistrationDisposer | undefined,
    private owner?: Activation,
  ) {
    for (const provider of providers) {
      provider.dependents.add(this);
    }
    for (let ancestor = this.owner; ancestor; ancestor = ancestor.owner) {
      if (!providers.includes(ancestor)) {
        ancestor.dependents.add(this);
        this.capturingAncestors.push(ancestor);
      }
    }
  }

  /**
   * Marks the setup callback as returned and restores ordinary nested cleanup ordering.
   *
   * A nested owner waiting for a running child still waits for the child's cleanup.
   * Otherwise the owner's captured disposer releases the nested registration as usual.
   *
   * @returns The running callback no longer prevents queued teardown.
   */
  finishSetup(): void {
    this.running = false;
    if (!this.stopping) {
      this.unlinkCapturingAncestors();
    }
  }

  /**
   * Marks this activation and its dependents as unavailable before any cleanup runs.
   *
   * @param pending - Queue of scopes awaiting cleanup, with dependencies before providers.
   * @returns A stop is scheduled only once for this activation and each affected dependent.
   */
  stop(pending: Set<Activation>): void {
    if (this.stopping) {
      return;
    }
    this.stopping = true;
    for (const dependent of [...this.dependents].reverse()) {
      dependent.stop(pending);
    }
    pending.add(this);
  }

  /**
   * Releases the callback cleanup and registrations and detaches the dependency links.
   *
   * The lifecycle owner calls this after setup and all dependent cleanup have finished.
   *
   * @returns Cleanup has been attempted and the activation no longer holds its providers.
   * @throws The cleanup failure, or AggregateError containing multiple failures.
   */
  release(): void {
    try {
      const releases = this.owned.reverse();
      if (this.cleanup) {
        releases.unshift(this.cleanup);
        this.cleanup = undefined;
      }
      releaseResources(releases, "Extension cleanup failed");
    } finally {
      this.owned.length = 0;
      for (const provider of this.providers) {
        provider.dependents.delete(this);
      }
      this.providers = [];
      this.unlinkCapturingAncestors();
      this.owner = undefined;
      const unlink = this.unlink;
      this.unlink = undefined;
      unlink?.();
    }
  }

  /**
   * Releases the setup-only holds on scopes that captured this activation's ownership chain.
   *
   * @returns Ancestor cleanup no longer has to wait for this activation.
   */
  private unlinkCapturingAncestors(): void {
    for (const ancestor of this.capturingAncestors) {
      ancestor.dependents.delete(this);
    }
    this.capturingAncestors.length = 0;
  }
}
