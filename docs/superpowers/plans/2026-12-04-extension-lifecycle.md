# Extension lifecycle and shared parameters implementation plan

Implement the approved design with subagent-driven development. The React editor owns this runtime state. Each panel keeps its existing local selection. TypeScript declarations belong to the public React package. The design builds on the setup, rollback, nested installation, and disposal contracts in `src/managers/extensions/` of `packages/react-rivto-editor`. Compare the previous `vs/shared-space` implementation when reusing behavior.

## 1. Registration, activation and removal

- [x] Extend `ReactEditorExtension` with optional `requires` IDs and optional typed `fields`. Expose active extensions through a mergeable `InstalledExtensions` map and `getExtension(id)`. Allow inspection of missing requirements for a waiting registration.
- [x] Implement the state transitions in the React extension manager. Reserve IDs on install. Activate when all requirements are active. Detect cycles, including cycles completed by a late install. Dispose dependents before their provider. Keep waiting dependents eligible for reactivation until the host disposes their own registration.
- [x] Preserve synchronous setup capture, rollback, idempotent disposers, nested installation ownership and error aggregation. A failed activation must leave no orphaned registration or handle. Scoped optional integrations must clean up on loss of either endpoint and reacquire on provider return.
- [x] Exercise dependency chains, multiple prerequisites, late activation, disposal during callbacks, throwing setup and teardown, duplicate IDs, editor shutdown and cleanup ordering. Confirm existing independent installations retain their ordering.

## 2. Shared contributions and package contracts

- [x] Add editor-local `extensions.shared` in the React extension manager. Export an augmentable `SharedParameters` interface from `@chulane/rivto-react`. Type `contribute(key, item)`, `values(key)` and `subscribe(key, listener)` by the declared key. Readers borrow stable readonly snapshots. The disposer returned by a contribution releases exactly one claim.
- [x] Count duplicate claims, notify only listeners for a changed key when its visible values change, and release setup-owned claims and listeners on rollback, removal and shutdown. Test editor isolation, stable identity, duplicate disposal, failed setup and unrelated-key notification counts.
- [x] Compile an external TypeScript consumer against the built package entry points. Cover augmentation from another module, exact inferred types, misspelled keys, wrong item types and absent installed extensions.

## 3. Migrate the preset and Edgeless consumers

- [x] Change `extensions/built-ins/built-ins.ts` so `standardPreset` installs children with the manager and delegates cleanup. Verify child IDs, conflicts, rollback and removal of the parent.
- [x] Declare the selection requirement on Edgeless movement. Inspect deletion, transform and the surface to identify any equivalent hard requirement or genuinely optional use. Preserve existing behavior when selection was optional and preserve panel-local adapters.
- [x] Introduce one typed class contribution consumed by a real canvas interaction. Keep `editorControlProps` for editor-owned DOM. Verify third-party controls and their descendants, live claim removal, and normal selection or movement after removal.
- [x] Document activation, reconnection, setup ownership, post-setup disposal, typed fields and custom key augmentation in the existing React package docs. Show a contributor and consumer that can install in either order.

## 4. Review and verify the assembled change

- [x] Review each worker diff against the approved behavior and `AGENTS.md`. Trace creation, dependency exposure, actual use and destruction. Review declaration ownership, stale handles, observer errors, nested callback capture and reentrant operations. Return actionable findings to the worker owning the code.
- [x] Run focused Jest regressions, rebuild exports, type-check the workspace and packaged consumer, run React Jest, and lint and format the changed files. Run the affected browser cases with 12 workers and rerun failures with one worker. Measure representative interactions at normal demo size and `?repeat=200` with one worker, checking the actual outcome and work performed.
- [x] Verify keyboard movement activates, suspends and reactivates exactly once. Verify control-class changes affect the intended gesture and editor. Record commands, outcomes, performance scope and remaining limitations.

## Review decisions

A connection owns every registration it creates synchronously. If it removes its own provider and requests a replacement while retiring, teardown cancels that nested registration. A replacement reserved from the old provider's cleanup activates after the old resources have been released. The lifecycle tests exercise both cases, including singleton resources and throwing cleanup.

The public declaration maps include feature-owned built-in types. The package build compiles a consumer against the generated declarations because the declaration bundler dropped a relative module augmentation that passed source checks. Literal provider IDs receive field checking at installation. Hosts that widen an ID to `string` are responsible for its field contract.

Surface rendering uses a stable ID for each mounted occurrence. A rendered regression confirmed that suspending one of two registrations of the same component preserves the surviving component's DOM node and local state in both mount positions.

## Verification on the assembled change

Five GPT-6.2 Sol Medium workers handled the lifecycle manager, shared registry and package types, built-in migrations, browser checks, and independent review. The shared-registry worker also fixed React mount identity after review. The independent reviewer reran the failure and retention reproductions against the assembled implementation.

| Check                                                             | Result                                                                                                                                          |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm test`                                                       | 459 tests passed across the core workspace suites.                                                                                              |
| `pnpm --filter @chulane/rivto-react test`                         | 895 tests passed across 149 suites.                                                                                                             |
| `pnpm --filter @chulane/rivto-react build` and `pnpm check-types` | Passed, including a consumer compiled against generated declarations. A separate consumer check against the packed tarball also passed.         |
| ESLint and Prettier on changed files                              | Zero lint errors, 19 function-length warnings, formatting passed.                                                                               |
| Production demo, Chromium and Firefox, 12 workers                 | All 32 focused behavior cases passed on the first final run. Coverage included movement, selection, transforms, class claims, and file actions. |
| Normal demo and `?repeat=200`, one worker                         | All 8 candidate performance cases passed, with 4 comparable baseline cases on `66fc2c37`.                                                       |

On the large demo the median synchronous keyboard movement took 3.60 ms in Chromium on both revisions and 9.50 ms in Firefox against a 10.50 ms baseline. Protected pointer input triggered zero measured selection writes or movement commands at either size. Each reported median uses four samples after warm-up. Across the comparable selection and movement scenarios, the largest absolute difference in the two-frame median was 1.30 ms. These measurements cover the exercised gestures. The full Playwright suite was outside this run.

Reproduce the new checks against a production demo preview with `PLAYWRIGHT_BASE_URL` set to its URL.

```bash
pnpm exec playwright test e2e/edgeless-extension-lifecycle.spec.ts --project=chromium --project=firefox --workers=12 --grep-invert @performance
pnpm exec playwright test e2e/edgeless-extension-lifecycle.spec.ts --project=chromium --project=firefox --workers=1 --grep @performance
```
