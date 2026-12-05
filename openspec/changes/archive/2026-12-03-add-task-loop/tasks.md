# Tasks

## 1. Baseline

- [x] 1.1 Verify the starting point on `feature/add-single-full-run-command` (on top of `afc3511`): `bun run test` and `bun run typecheck` pass before any code change, and `openspec validate add-task-loop --strict` passes.

## 2. Flags

- [x] 2.1 In `src/args.ts`, accept `--task` with `--loop`, `--restart-loop`, `--stop-loop`, `--notices` and `--triage-questions`. Make `--grills` and `--parallel` with `--task`, `--stage` with `--loop` or `--restart-loop`, and `--notices` or `--stop-loop` with any flag other than `--task` usage errors (design D8). Add the task loop's lines to the usage text and the flags to the README's flag table. Verify with `args.test.ts`: one test per scenario of "Task loop flags", the modified "Loop flags" and "Restart and update check flags", and the flag half of the modified "Triage questions flags and exit code".
- [x] 2.2 Record `--task <source>:<id>` in `loopFlags`, right after `--json` (design D8). Verify with `loop-args.test.ts`: the recorded order with and without a task, and that the arguments of a loop started without `--task` are unchanged.

## 3. The task loop's directory

- [x] 3.1 Add the task loop's directory, `<state>/task-loops/<key>/` with an encoded id (design D2), as one function that every loop mode uses to choose its directory from `args.task`. Verify with a unit test: `linear:DOT-120`, `beads:agentic-task-2x0` and `github:o/r#228` give distinct keys that hold no `/` or `#`, and a run without `--task` gets the state directory.
- [x] 3.2 Verify that the loop lock, `files.ts`, `--notices` and `--stop-loop` work unchanged on that directory. Verify with tests in `lock.test.ts`, `files.test.ts`, `wait-notices.test.ts` and `stop.test.ts`: one test per scenario of "Task loops beside the loop", "A task loop's files", "Waiting for a task loop's notices" and "Stopping a task loop". A task loop and the loop each hold their lock at once, and a second task loop of one task is refused with code 3.

## 4. The driver

- [x] 4.1 Add the optional `ended(report)` and `waitAfter(report)` members to `LoopIo` and use them in `runLoop` (design D1, D6). A reason records the iteration's lines, then the stop line with that reason, releases the lock and returns 0. `waitAfter` sets the wait and the summary line's next time. Verify with `loop.test.ts`: an iteration that ends the loop, the order of its lines, exit code 0 and the released lock. Also verify a held run lock followed by a one-minute wait and `· next` one minute later, and that a loop without the members behaves as before. The existing loop tests must pass unchanged.
- [x] 4.2 Write `taskLoopEnd(report, memory)` as a list of small predicates, in the order of the table in design D3, with the stop line reasons of design D11. It reads the report and the task's attempts from `ReconcileData`. Add the unreadable-prerequisites memory of design D4. Verify with a test per row of the table, built on report fixtures. Add one per wait it must not end on: quota, held run lock, started attempt, the task's own running attempt reported as taken, a pending cleanup, review bots, blocker, asked later. Also verify the second unreadable iteration in a row and the scenarios of "A task loop ends when its task cannot advance", "A task loop keeps waiting" and "The stop line of a task loop that ends". Check that `bun run lint:fallow` reports no function over the complexity budget.
- [x] 4.3 When the split exclusion does not carry the task's open subtasks, add their ids to its data (design D3). Verify with a test in `select` that the exclusion of a Linear task with two open children names both, and that the selection report is otherwise unchanged.
- [x] 4.4 Give the blocked exclusion the task's open blockers as its detail, and name them in `launch`'s wait reason: `<source>:<id> is excluded: blocked by <blocker>, …` (design D3). Verify with a `launch` test that a Linear task with two open blockers waits with both named, a `select` test that the selection report is unchanged, and a notices test that the summary line of that iteration names them. Add the scenario "Open blocker" of "A task loop keeps waiting" to the task loop tests of 4.2.
- [x] 4.5 End a task loop on "is not an open task" only when no attempt of the task is open in the state directory (design D3; decided in the Inbox after the apply). A task closed by its merge while its `ready-to-merge` session still runs keeps the task loop waiting, and the iteration that finalises that attempt ends it, with the `✔ … ready-to-merge → closed` line in its notices. Verify with `taskLoopEnd` tests (closed task with a started attempt: wait; with a pending cleanup: wait; never-found task with no attempt: end; reconcile not evaluable: wait) and a run test of the merge case.

## 5. The task loop mode

- [x] 5.1 In `src/run.ts`, start a task loop for `--loop --apply --task`: `runLoop` with the task loop's directory, `pipelineReport` with `args.task` against the state directory, `ended` and `waitAfter` (design D1). Run the dry iteration for `--loop --task` without `--apply`. Verify with `run.test.ts`: the scenarios of "Starting a task loop", "A task loop's iteration" and "What a task loop shares with the loop". The task loop's notices must land in its directory, the loop's files stay untouched, and the next stage must launch in the iteration that finalises the previous one.
- [x] 5.2 Make `capacity` and `slots(ctx)` bind only when `args.loop` is set and `args.task` is not (design D6). Verify with `capacity` and `select` tests: the scenarios of the modified "Only the loop is bound", including "Task loop over the limit", and that an iteration of the loop is still bound.
- [x] 5.3 Give a task loop's `launch` the `wait` and `merge` checks of `select`, the merge one computed with its interval (design D7), and keep a manual `run --task` as it is. Verify with tests for the scenarios "Review bots still reviewing", the modified "Waiting for review bots", "A task asked later waits" and "A pull request merged by hand finishes the task". In each, a manual `run --task` of the same task must still launch at once.
- [x] 5.4 Filter the attempts `reconcile` takes (design D10): a task loop takes only its task's, and every other run drops those of live task loops' tasks, read as in design D5. Verify with `reconcile` and `run` tests: the scenarios of "Which attempts reconcile takes" and "Another task's attempt completed". `capacity` must still count every open attempt, and a run with no live task loop must take every attempt as today.
- [x] 5.5 Verify "The reason to end comes from the pass" with a test that runs a task loop's iteration and then a run given the same task on one fixture state. Both reports must give the same `launch` outcome and reason.

## 6. The loop leaves a followed task alone

- [x] 6.1 Add the `task loop` exclusion to `select` (design D5): read the live task loops' locks and arguments, exclude their tasks after classification, never for a supplied task, never as stuck. Add it to the selection report, its JSON and the README's exclusions list. Verify with `select` tests: one test per scenario of "A task a task loop follows is excluded", plus an unreadable lock or arguments file that excludes nothing.

## 7. Restart, triage questions and commands

- [x] 7.1 Make `--restart-loop --task` restart that task loop from its directory and recorded arguments, with the "nothing to restart" lines and a start line that carry `--task` (design D8). Verify with `restart.test.ts`: the scenarios of "Restarting a task loop" and the modified "Restart and update check flags". The loop must receive no signal.
- [x] 7.2 Make `--triage-questions --task` read only the task's source and list only that task's questions. Verify with `label-triage` questions-mode tests: the scenarios of "Triage questions of one task" and "Combined with a task".
- [x] 7.3 Update `commands/loop.md` (design D9): with `--task`, run the triage questions, `--notices` and the restart with the task, quoted. Update `commands/loop-stop.md` to accept and pass `--task`, with its argument hint, and `commands/loop-restart.md` to pass `--task` on. Verify by reading each step against "Questions before a task loop starts", "The relay of a task loop", the modified "The stop command", "Questions before a restart" and "The relay answers a restart line". Also check that `claude plugin validate` and `bun run lint:marketplace` pass.
- [x] 7.4 In the README, add "The task loop" under the loop section: starting it, the cases in which it ends, running beside the loop, which runner reconciles which attempts, stopping and restarting it, its directory. Include the note to run `/reload-plugins` after an update before the first `/autonomous:loop --task` (design D9). Add `--task` to the loop, stop and restart commands in the command table. Verify with `bun run lint:markdownlint` and by reading every statement against the spec deltas, the glossary's "Task loop" and ADR 0011.

## 8. Integration

- [x] 8.1 Run the repository's checks: `bun run lint:oxfmt`, `bun run lint:eslint`, `bun run lint:knip`, `bun run lint:fallow`, `bun run typecheck` and `bun run test`. Verify that all pass.
- [x] 8.2 Exercise a real task loop with a temporary `AUTONOMOUS_STATE`. Start `--loop --apply --task` on a task chosen with the person, then check four things: the first iteration's summary line in its notices, `--notices --task`, `--stop-loop --task` stopping only it while a loop runs, and the loop's report naming the task as `task loop`. This writes to a real tracker (labels, `taken`), so run it only after the person's go-ahead, and record the run in `evidence/` of this change.
- [x] 8.3 Run `openspec validate add-task-loop --strict` and verify it passes.

## Workflow follow-up

- File as a follow-up task any duplication between `run` and the task loop found during implementation (proposal, out of scope).
- Archive the change after the pull request is merged.
