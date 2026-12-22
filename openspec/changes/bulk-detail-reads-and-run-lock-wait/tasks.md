# Tasks

Paths are relative to `plugins/autonomous/`. "Tests" are Vitest files beside the code; run them with `bun run test`.

## 1. Before the code

- [x] 1.1 Merge `main`. If `launch-before-label-triage` (#222) or `dispatch-launches-to-hosts` (#224) has landed, bring the current text of "Iteration summary line" and "Step lines in the notices" into this change's `autonomous-loop` delta, keeping this change's edits. Verify with `openspec validate bulk-detail-reads-and-run-lock-wait --strict` and by comparing both blocks with `openspec/specs/autonomous-loop/spec.md`: only this change's edits differ.

## 2. Bulk detail reads (design D1 to D3)

- [x] 2.1 Replace `WorkReader.detail` with `details(tasks)` in `src/select/types.ts`, and adapt the GitHub reader, `readUnit` in `src/attempts/launch.ts`, `readTask` in `src/pull-request/mode.ts` and `fakeReader` in `src/select/test-fixtures.ts`. Verify that the launch, pull-request and GitHub reader tests pass, with a GitHub test that a failed call ends the read and that an empty list makes no call.
- [x] 2.2 Beads: one `bd list --all --json --limit 0`, children and child count from `parent`. Verify with reader tests: one call for several tasks and none with `--parent`; open and closed children; a task with no child; a closed child with an unexpected field elsewhere; no call for an empty list.
- [x] 2.3 Linear: `linear issue view` in batches of 40. Verify with reader tests: 86 tasks make calls of 40, 40 and 6; 41 tasks, where the second answer is an object; entries in another order; an entry missing, whose id the error names; a failing batch, whose error names the command and after which no other batch runs.
- [x] 2.4 Two passes in `selectCandidates`, and `readTasks` splitting the details by source. Verify with tests in `src/select/candidates.test.ts` and `src/select/step.test.ts`: one `details` call per source; excluded tasks are not in it; a `no-loop` task in `ready-to-merge` is in it, with no call of its own; a failed read is `not-evaluable`, names the source, and finishes no merge by hand; the order of the exclusions in the report does not change.
- [ ] 2.5 Update the README's description of the `select` step's reads. Verify that `grep -n "bd list --parent\|issue view" README.md` finds no text that says one call per Beads or Linear task.

## 3. The lock and its wait (design D4, D5, D8)

- [x] 3.1 In `src/attempts/lock.ts`, write and read the optional `holder`, and return from a refusal whether the lock is held, by whom and since when. Verify in `src/attempts/lock.test.ts`: a lock with a holder, without one, with a holder that is not a string, ownerless within its grace, and an error that is not a held lock. The refusal's text does not change.
- [x] 3.2 Generalise `lockWhenFree` (limit, stop signal, one callback at the first minute, only for a held lock), use it in `pipelineReport` and `runDiscard` with 5 minutes, and pass each caller's holder. Verify in `src/run.test.ts`, with a fake clock and wait: a run proceeds when the lock is released within 5 minutes; it is `not-evaluable` as today when it is not; a holder that dies is reclaimed; a discard does both; a dry run waits; a state directory that cannot be written fails at once; the update check mode still waits 8 minutes, and `loopUpdateCheck` and the restart's checks do not wait. Adapt the tests that expect a refusal at once.
- [x] 3.3 Give the steps the time at which the lock was taken as `ctx.now`. Verify that after a wait of 4 minutes the report's start time is the run's and a step sees the later time.
- [ ] 3.4 Update "The run lock" and "Discard" in the README, and the sentences elsewhere in it that say a run found the lock held and gave up. In `docs/adr/0011-task-loops-run-beside-the-loop.md`, say in the consequence on the run lock that a task loop first waits up to 5 minutes, and tries again a minute after a wait that ran out. Verify by reading every hit of `grep -n "run lock" README.md` against the spec.

## 4. The wait in a loop (design D6, D7)

- [x] 4.1 Add the waiting line's notice and log forms to `src/loop/notices.ts`. Verify in `src/loop/notices.test.ts`: the exact line of the spec, a holder without a name, no owner, the UTC and JSON log forms, no control characters.
- [ ] 4.2 Pass the stop signal and the callback through `LoopIo.iterate`, and handle a stopped wait. Verify in `src/loop/loop.test.ts` and `src/run-task-loop.test.ts`: a wait of over one minute records exactly one waiting line, with its holder and end; one of 40 s records none; the holder changing adds none; a stop during the wait ends the loop without waiting out the 5 minutes, with a stop line, no summary line and code 0, for the loop and a task loop; a stop after the lock was taken lets the iteration end; a task loop refused after its wait tries again one minute later.
- [ ] 4.3 Document the waiting line in the README (notices, symbols, files, task loop) and name it among the lines that `commands/loop.md` and `commands/loop-restart.md` relay. Verify that the tests that read the command files pass (`src/loop/relay-text.test.ts`) and cover the new line.

## 5. The deadline of a run by hand (design D9)

- [ ] 5.1 Give a run by hand that waited its deadline, and bound its judgement, comparison and update check calls with it. Verify in tests with a fake clock: a comparison gets the time left; none starts after the deadline; a run that did not wait and an iteration of a loop get the usual limits; an update is not installed with less than 30 s left.
- [ ] 5.2 Stop `launch` before its first write when less than 2 minutes are left. Verify in `src/attempts/launch.test.ts`: `wait` with `waited: "no-time-left"` and the reason, with no workspace, attempt or `taken`; enough time launches; a dry run reports what it would launch; and in `src/run.test.ts` that such a run exits with code 2.
- [ ] 5.3 Say in `commands/run.md` and the README that a run can wait up to 5 minutes, and what a run that waited does when its time is short. Verify that the tests that read `commands/run.md` pass.

## 6. Whole change

- [ ] 6.1 Run `bun run test`, `bun run typecheck`, `bun run lint:eslint`, `bun run lint:oxfmt`, `bun run lint:markdownlint`, `bun run lint:knip`, `bun run lint:fallow` and `bun run lint:marketplace`, and `openspec validate bulk-detail-reads-and-run-lock-wait --strict`. All pass.
- [ ] 6.2 Run one dry iteration against the real trackers with a temporary state directory, and compare its exclusions with those of the code on `main` at the same moment. Verify that they are the same apart from tasks that changed in between, that `select` takes well under a minute apart from the comparison, and that nothing was written to a tracker.

## Workflow follow-up

- On merge: close DOT-177, and remove the batched-view item from `agentic-task-ezz1`, which keeps its other two.
- After the release, live, without blocking the merge: one hour with the loop and at least three task loops shows no iteration of a task loop `not-evaluable` because of the run lock. If some are still refused, open a task for a shorter span of the lock.
- After the release of this change and DOT-228, live: a real start of the loop launches its first session in under 2 minutes from its start line.
- Archive the change once it is merged, after checking the two requirements shared with #222 and #224 again.
