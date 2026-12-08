# Tasks

## 1. The launch kind in the attempt record

- [x] 1.1 Add `named: boolean | null` to `AttemptRecord` in `plugins/autonomous/src/attempts/record.ts`, and accept it in `parseRecord` (`state.ts`): absent or `null` reads as `null`, any non-boolean value is rejected (design D1). Verify with `state.test.ts` cases for a record without the key, with `true`, with `false`, and with a string value.
- [x] 1.2 Set `named` in `begin()` of `plugins/autonomous/src/attempts/launch.ts` from `ctx.args.task !== undefined`, and keep it on every later write (stage-sessions "The attempt record"). Verify with `launch.test.ts` cases: a run with `--task` and a task loop iteration write `true`, a run without `--task` and a loop iteration write `false`, and the value survives the move to `started`.
- [x] 1.3 Update every test fixture that builds an `AttemptRecord` (`attempts/test-fixtures.ts` and the others `bun run typecheck` names) so the type checks. Verify with `bun run typecheck`.

## 2. Reconcile hands the named ids to capacity

- [x] 2.1 Add `named?: AttemptId[]` to `ReconcileData` in `plugins/autonomous/src/attempts/reconcile.ts`: the sorted ids of the records, taken or left open, that hold their task when read and whose `named` is `true`; absent when empty (design D2). Keep `leftOpen` as it is. Verify with `reconcile.test.ts` and `reconcile-task-loops.test.ts` cases: a named attempt taken, a named attempt left open, a loop-launched attempt left open (in `leftOpen`, not in `named`), and a legacy record (in neither).

## 3. Capacity counts only the attempts that occupy slots

- [ ] 3.1 In `plugins/autonomous/src/capacity/step.ts`, split the open ids by `named`: `occupied`, `attempts` and `full` count only the others, and `KindCapacity` gains `named: AttemptId[]` (design D3). Verify with `capacity/step.test.ts` cases for each slot-limits scenario this change adds or rewrites: a supplied-task attempt, a task loop's attempt, a task loop that stopped, a retained named attempt, a loop-launched attempt of a followed task, a legacy record, the incident (work 1/2 not full with `linear:DOT-199:qa:1` named), "Manual run over the limit" and "Task loop over the limit".
- [ ] 3.2 In `capacity/render.ts`, print each kind's named attempts after its counted ones, as `<id>  named, not counted`. Verify with `capacity/render.test.ts`, and that the `--json` data names a named attempt only under `named` ("Named attempts listed apart", "Named attempts in JSON").
- [ ] 3.3 Rewrite the README's "Slots and the `capacity` step" section (`plugins/autonomous/README.md`) so a slot is an open attempt whose task selection chose, a named launch occupies none (retained included), legacy records count, and the report lists named attempts apart; update the capacity report example if the section shows one. Rewrite the task loop section's sentence that each of its attempts occupies a slot the loop counts, and the `capacity` line of `plugins/autonomous/commands/run.md`. Verify with `bun run lint:markdownlint` and `bunx oxfmt --check --no-error-on-unmatched-pattern plugins/autonomous/README.md plugins/autonomous/commands/run.md`.

## 4. The slots-full summary line

- [x] 4.1 In `plugins/autonomous/src/loop/notices.ts`, when the step that stopped is `select` with outcome `wait` and it excluded at least one task as `no-free-slot`, render `⏸ nothing to launch: slots full: <full kinds> · <n> wait for a slot` from `capacity`'s data, kinds in the order grill, work, merge (design D4). Verify with `loop/notices.test.ts` cases for the three scenarios of autonomous-loop "Full slots in the summary line", and that the "Slots full" scenario (a `capacity` wait) keeps its line.
- [ ] 4.2 Add the slots-full line to the README's "Notices" section next to the `capacity` example. Verify with `bun run lint:markdownlint`.

## 5. Upgrade note and integration

- [ ] 5.1 Add an "Upgrading to named launches that occupy no slot" note to the README's upgrade notes: a loop on an older version is not evaluable once this version launches an attempt, until the update check restarts it; attempts launched before the release count until they end; rolling back needs every attempt this version launched finished or discarded (design "Risks", "Migration Plan"). Verify with `bun run lint:markdownlint`.
- [ ] 5.2 Run the repository checks and verify each passes: `bun run lint:oxfmt`, `bun run lint:eslint`, `bun run lint:knip`, `bun run lint:fallow`, `bun run typecheck`, `bun run test`, and `openspec validate named-launches-occupy-no-slot --strict`.

## Workflow follow-up

- Archive the change once the pull request's reviews are settled, and check that the archived `slot-limits`, `stage-sessions` and `autonomous-loop` specs read as the deltas say.
