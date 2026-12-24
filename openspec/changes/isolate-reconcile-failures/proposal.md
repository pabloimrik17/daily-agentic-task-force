# Proposal

Task: beads:agentic-task-m3lm

## Why

When `reconcile` fails on one attempt, the whole step is `not-evaluable` and the run stops there. The loop then launches nothing for any task, and every iteration repeats the same failure. On 2026-12-08, with autonomous 3.1.0, one attempt whose session could not be started stalled the loop until a person restarted it with a workaround.

A `created` attempt whose session is gone has a second problem: `reconcile` only ever tries to start it, so it fails forever. In Rex the agent runs from the session's creation, so that agent may already have finished its stage.

## What Changes

- **A failure of one attempt fails only that attempt.** The attempt keeps its state, the step's reasons name it with its error, the other attempts are reconciled and the step is `advance`. This covers a failed start, observation, tracker read, session search, and removal of `taken` on abort.
- **Only a failure that names no attempt makes `reconcile` `not-evaluable`:** a configuration that cannot be loaded, or attempt records that cannot be listed or read.
- **A `created` attempt whose start fails has its session observed.** When the session is gone, the attempt is finalised if its stage completed and retained otherwise, as a `started` one is. In any other case it stays `created`, and the next `reconcile --apply` tries the start again, with no limit.
- **The loop tells each failure on every iteration that has it**, as a detail line `⚠ reconcile failed <attempt>: <error>`. Today the summary line carries the error, because the iteration stops at `reconcile`; once the iteration goes on, it no longer can.
- A task whose attempt failed is still left out of selection for its open attempt, still occupies its slot, and is not counted as stuck.

Not breaking: no flag, configuration key, record field or file format changes. One visible difference is that a run by hand no longer exits with code 3 only because an attempt failed in `reconcile`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `stage-sessions`: the outcome of `reconcile` when one attempt fails, what happens to a `created` attempt whose start fails, and which attempts can be retained.
- `autonomous-loop`: a detail line for each attempt `reconcile` failed on.

## Impact

- Code: `plugins/autonomous/src/attempts/reconcile.ts`, `plugins/autonomous/src/loop/notices.ts` and `plugins/autonomous/src/loop/task-loop-end.ts`, with their tests.
- Docs: `plugins/autonomous/README.md`. The glossary entry "Retained attempt" in `plugins/autonomous/GLOSSARY.md` was already widened on this branch by the grill.
- Out of scope: the `launch` step's own failed start, a retry limit or failure counter, counting the task as stuck, unreadable attempt records (agentic-task-18kh), and cleaning up attempts that earlier failures left behind.
