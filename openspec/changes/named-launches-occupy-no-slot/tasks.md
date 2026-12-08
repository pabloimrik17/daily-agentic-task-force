# Tasks

## 1. The launch kind in the attempt record

- [x] 1.1 Add `named: boolean | null` to `AttemptRecord` in `plugins/autonomous/src/attempts/record.ts`, and accept it in `parseRecord` (`state.ts`): absent or `null` reads as `null`, any non-boolean value is rejected (design D1). Verify with `state.test.ts` cases for a record without the key, with `true`, with `false`, and with a string value. Superseded on disk by 6.1.
- [x] 1.2 Set `named` in `begin()` of `plugins/autonomous/src/attempts/launch.ts` from `ctx.args.task !== undefined`, and keep it on every later write (stage-sessions "The attempt record"). Verify with `launch.test.ts` cases: a run with `--task` and a task loop iteration write `true`, a run without `--task` and a loop iteration write `false`, and the value survives the move to `started`.
- [x] 1.3 Update every test fixture that builds an `AttemptRecord` (`attempts/test-fixtures.ts` and the others `bun run typecheck` names) so the type checks. Verify with `bun run typecheck`.

## 2. Reconcile hands the named ids to capacity

- [x] 2.1 Add `named?: AttemptId[]` to `ReconcileData` in `plugins/autonomous/src/attempts/reconcile.ts`: the sorted ids of the records, taken or left open, that hold their task when read and whose `named` is `true`; absent when empty (design D2). Keep `leftOpen` as it is. Verify with `reconcile.test.ts` and `reconcile-task-loops.test.ts` cases: a named attempt taken, a named attempt left open, a loop-launched attempt left open (in `leftOpen`, not in `named`), and a legacy record (in neither).

## 3. Capacity counts only the attempts that occupy slots

- [x] 3.1 In `plugins/autonomous/src/capacity/step.ts`, split the open ids by `named`: `occupied`, `attempts` and `full` count only the others, and `KindCapacity` gains `named: AttemptId[]` (design D3). Verify with `capacity/step.test.ts` cases for each slot-limits scenario this change adds or rewrites: a supplied-task attempt, a task loop's attempt, a task loop that stopped, a retained named attempt, a loop-launched attempt of a followed task, a legacy record, the incident (work 1/2 not full with `linear:DOT-199:qa:1` named), "Manual run over the limit" and "Task loop over the limit".
- [x] 3.2 In `capacity/render.ts`, print each kind's named attempts after its counted ones, as `<id>  named, not counted`. Verify with `capacity/render.test.ts`, and that the `--json` data names a named attempt only under `named` ("Named attempts listed apart", "Named attempts in JSON").
- [x] 3.3 Rewrite the README's "Slots and the `capacity` step" section (`plugins/autonomous/README.md`) so a slot is an open attempt whose task selection chose, a named launch occupies none (retained included), legacy records count, and the report lists named attempts apart; update the capacity report example if the section shows one. Rewrite the task loop section's sentence that each of its attempts occupies a slot the loop counts, and the `capacity` line of `plugins/autonomous/commands/run.md`. Verify with `bun run lint:markdownlint` and `bunx oxfmt --check --no-error-on-unmatched-pattern plugins/autonomous/README.md plugins/autonomous/commands/run.md`.

## 4. The slots-full summary line

- [x] 4.1 In `plugins/autonomous/src/loop/notices.ts`, when the step that stopped is `select` with outcome `wait` and it excluded at least one task as `no-free-slot`, render `⏸ nothing to launch: slots full: <full kinds> · <n> wait for a slot` from `capacity`'s data, kinds in the order grill, work, merge (design D4). Verify with `loop/notices.test.ts` cases for the three scenarios of autonomous-loop "Full slots in the summary line", and that the "Slots full" scenario (a `capacity` wait) keeps its line.
- [x] 4.2 Add the slots-full line to the README's "Notices" section next to the `capacity` example. Verify with `bun run lint:markdownlint`.

## 5. Upgrade note and integration

- [x] 5.1 Add an "Upgrading to named launches that occupy no slot" note to the README's upgrade notes: a loop on an older version reads every record and counts the named attempts until the update check restarts it; attempts launched before the release count until they end; rolling back is reverting the release (design "Risks", "Migration Plan"). Verify with `bun run lint:markdownlint`.
- [x] 5.2 Run the repository checks and verify each passes: `bun run lint:oxfmt`, `bun run lint:eslint`, `bun run lint:knip`, `bun run lint:fallow`, `bun run typecheck`, `bun run test`, and `openspec validate named-launches-occupy-no-slot --strict`.

## 6. The launch kind beside the record (QA finding f1)

- [x] 6.1 Keep the launch kind out of `record.json`: `writeRecord` writes it to `launch.json` in the attempt's directory before the record, and no launch file for `null`; `readRecord` reads it, an absent file as `null`; `parseRecord` keeps the keys an earlier build accepts and rejects `named` (design D1). Verify with `state.test.ts` cases: no `named` key in `record.json` for `true`, `false` and `null`; the launch file round-trips through `readRecord` and `listRecords`; no launch file reads `null`; a later write keeps the kind; a malformed launch file is an error naming the file.
- [x] 6.2 Check against the previous release (stage-sessions "Records readable by an earlier version"): launch a named and a selected attempt with this version, then run the previous release's `--loop` with the attempts open, discarded, and finished. Verify that its `reconcile` advances each time, and that this version still lists the named attempt as not counted after the previous release has run.
- [x] 6.3 Rewrite design D1, "Risks" and "Migration Plan", the proposal's compatibility note, the stage-sessions delta, the README's attempt directory listing and its upgrade note. Verify with `openspec validate named-launches-occupy-no-slot --strict` and `bun run lint:markdownlint`.
- [x] 6.4 Bind `launch.json` to its record by `pendingAt`, the time of the record's first state, and read its launch kind only when that time matches (QA finding x2, design D1). Verify with a `state.test.ts` case for a launch file bound to another record, and with the x2 scenario: an orphan launch file, a launch by the previous release in the same directory, then this version counts that attempt.

## Workflow follow-up

- Archive the change once the pull request's reviews are settled, and check that the archived `slot-limits`, `stage-sessions` and `autonomous-loop` specs read as the deltas say.
