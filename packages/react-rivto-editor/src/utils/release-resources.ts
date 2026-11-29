/** Releases resources owned by the React editor and its extensions. @module */

/**
 * Attempts every captured cleanup in the supplied order and retains all failures.
 *
 * A snapshot permits callbacks to remove other registrations during teardown.
 * A single failure keeps its original identity; multiple failures are aggregated.
 *
 * @param releases - Resource cleanup operations in the order in which they must run.
 * @param errorMessage - Message for an aggregate of multiple failures.
 * @param errors - Earlier failures to preserve, such as the original setup error.
 * @returns Every cleanup was attempted without failure.
 * @throws The single failure, or AggregateError after all cleanup attempts.
 */
export function releaseResources(
  releases: readonly (() => void)[],
  errorMessage: string,
  errors: unknown[] = [],
): void {
  for (const release of [...releases]) {
    try {
      release();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length === 1) {
    throw errors[0];
  }
  if (errors.length > 1) {
    throw new AggregateError(errors, errorMessage);
  }
}
