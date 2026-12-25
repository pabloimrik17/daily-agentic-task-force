# Proposal

Task: beads:agentic-task-zonf1

## Why

On a busy Mac, tests that execute a script they have just written can go over Vitest's default limit of 5 s, because the first execution of a new executable file is slow. The pre-push hook runs the whole suite, so one such timeout blocks every push of the repository, the loop's pushes included. It happened twice on 2026-12-24.

## What Changes

- The `plugins/autonomous/src/hosts/rex.test.ts` test "finds `claude` in ~/.local/bin and `bun` in ~/.bun/bin first, with a bare PATH" gets its own limit of 30 s. What it checks does not change.
- The `plugins/autonomous/src/label-triage/trackers/beads-sync.test.ts` test "asks the configured database, not one an inherited BEADS_DIR names", the other test that executes a file it has just written, gets the same limit.
- The `scripts/oxfmt-config.test.ts` tests, which start `oxfmt` and timed out once that day, get the same limit.
- The global `testTimeout` and the pre-push hook do not change.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

None. Only test time limits change, so the change sets `skip_specs: true`.

## Impact

Three test files. No plugin behaviour, dependency, version or release changes.
