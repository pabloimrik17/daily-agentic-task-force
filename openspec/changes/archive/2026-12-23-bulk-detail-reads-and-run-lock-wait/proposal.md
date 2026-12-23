# Proposal

Task: linear:DOT-247

## Why

An iteration of the loop holds the run lock from its first step to its launch, and that has taken from 5 to 40 minutes. The time goes to selection, which reads each task's children and details with one tracker call per task, one after another: the `select` step still takes 290 seconds in the median, and up to 520. Meanwhile every task loop beside it is refused, 87% of their iterations on 2026-12-12, and each refusal wakes the session that hosts the task loop for nothing.

## What Changes

- **Bulk detail reads.** Selection gets the children of every Beads task from one full listing, and the details of the Linear tasks from `linear issue view` with up to 40 issues per call. It never makes one call per Beads or Linear task again. GitHub keeps its call per task.
- **A bounded wait for the run lock.** An iteration of the loop or of a task loop, a run or a dry run started by hand, and a discard wait up to 5 minutes for a held run lock, and are `not-evaluable` only when it is still held then. Today they give up at once. The lock's span does not change.
- **One waiting line.** When an iteration of a loop has waited one minute, it records one notice that says who holds the lock, since when, and until when it waits. A shorter wait records nothing:

  ```text
  16:07 ⋯ busy: run lock held by the loop since 16:05 · waiting until 16:11
  ```

- **The run lock names its holder**, so the waiting line can say it.
- **A stop ends the wait at once.** The loop records its stop line and no summary line for the iteration that never started.
- **A run started by hand that had to wait ends in time.** It aims to end within 9 minutes of its start, inside the Bash tool's 10, and launches nothing when less than 2 of those minutes are left.

No flag, configuration key, exit code or report schema changes. Not breaking: a minor release of the `autonomous` plugin.

**Non-goals:** a shorter span of the lock; retrying a failed tracker read, or selecting without that tracker; the loop yielding to waiting task loops; parallel reads or a cache of details; a wait for the loop's own update check between iterations or for the restart's check; the machine's load (DOT-248); the order of the label triage (DOT-228); the other items of `agentic-task-ezz1`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `work-selection`: how selection reads the details of its tasks, and what a failed bulk read does.
- `stage-sessions`: a run waits for a held run lock; the lock names its holder; the clock and the time limit of a run that waited.
- `autonomous-loop`: the waiting line, a stop during the wait, and the summary and step lines of an iteration that waited.
- `task-loop`: the retry a minute later applies once the wait has run out.

## Impact

- Code in `plugins/autonomous/src/`: `select/types.ts`, `select/readers/`, `select/candidates.ts`, `select/step.ts`, `attempts/launch.ts`, `pull-request/mode.ts` (the readers' contract); `attempts/lock.ts`, `run.ts`, `runner.ts`, `loop/loop.ts`, `loop/notices.ts` (the wait), with their tests.
- Docs: `plugins/autonomous/README.md`, `commands/run.md`, `commands/loop.md`, `commands/loop-restart.md` and ADR 0011 in `plugins/autonomous/`. The glossary's "Run lock" entry already describes the wait.
- `run.lock` gains an optional field. A copy of an earlier version ignores it, and its own locks are read as before.
- Overlaps with the open pull requests #222, #224, #218 and #219; `design.md` says what each needs.
- On merge, DOT-177 is closed and `agentic-task-ezz1` loses its batched-view item.
