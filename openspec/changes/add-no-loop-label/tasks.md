# Tasks

## 1. Before any code

- [x] 1.1 Rebase on `main` once `add-task-loop` is merged, copy every MODIFIED block of this change again from the main specs as they then stand, and place the no-loop exclusion relative to the task loop's own exclusion (no-loop after it, both before `labelled-this-run`), rewriting the position stated in the work-selection requirement "A task left out by no-loop is excluded" to name it. Confirm that a task loop's pass reaches `launch` with `--task` set, so it counts as a named launch (design D3). Verify with `openspec validate add-no-loop-label --strict` and a read of the task loop's launch path.
- [x] 1.2 Renumber ADR 0013 and its links in `GLOSSARY.md` if another branch merged an ADR with that number first. Confirm `bun run test`, `bun run typecheck` and `bun run lint:fallow` pass before any code change. Verify by running the three commands and `bun run lint:markdownlint`.

## 2. The label

- [ ] 2.1 Add `no-loop` to the contract: the constant, `UNGROUPED_LABELS`, `COLOURS` (`#374151`) and `MEANINGS`, and reject configuration aliases for it (design D1). Verify with the contract, configuration and bootstrap tests, one test per scenario of the label-contract delta, `criteria.test.ts` unchanged and passing, and a Beads repository-inference test where `no-loop` is not a signal.

## 3. Selection

- [ ] 3.1 Add the `no-loop` exclusion to `select/types.ts`, `BEFORE_DETAIL` after `triage-me`, and `EXCLUSION_NAMES` in the same position (design D2). Verify with `candidates.test.ts` and `render.test.ts`, one test per scenario of the work-selection requirement "A task left out by no-loop is excluded", and the existing exclusion tests unchanged.
- [ ] 3.2 Add `named` to `CandidateDeps`, set by `launch` only when the run was given `--task` (design D3). Verify with `launch.test.ts` on fakes, one test per scenario of "A named launch ignores no-loop".
- [ ] 3.3 Judge a no-loop task whose next stage is `ready-to-merge` again as if it did not carry the label, and keep only a `merged` verdict (design D4). Verify with `candidates.test.ts` and `step.test.ts`, one test per scenario of "A merged no-loop task is finished".
- [ ] 3.4 Add `noLoop` to `SelectData`, filled as soon as the tasks are read with every open task that carries the label, of every scope, and to the JSON data (design D5). Verify with `step.test.ts`, one test per scenario of "Tasks that carry no-loop in the step's data".

## 4. The loop

- [ ] 4.1 Record the no-loop line `⏭ no-loop <n>: <names>` after the other detail lines of the first iteration of a loop whose select step read the tasks, once per loop process, and add `⏭` to the notice symbols (design D5). Verify with `notices.test.ts` and the loop tests, one test per scenario of the autonomous-loop delta (the ADDED requirement and the MODIFIED "Notice symbols" and "Detail lines"), the stuck notices and the `need you` count unchanged.

## 5. Documentation

- [ ] 5.1 Update the README: the label contract section (the advice for work by hand moves from `taken` to `no-loop`, and `taken` is described as the runner's mark), the colour table, the `select` step's exclusions and report, the select step's JSON data (`noLoop` beside `readyToClose`), the supplied task, the `taken` label section, the loop's notices, the external review upgrade note that says to mark a task `taken` to keep it out, and upgrade notes that say to run `/autonomous:run --bootstrap-labels`. Update `commands/loop.md` if it lists notice kinds. Verify with `bun run lint:markdownlint`, `bun run lint:oxfmt` and a read against the specs and `GLOSSARY.md`.

## 6. Integration

- [ ] 6.1 Run the full toolchain (`bun run test`, `bun run typecheck`, `bun run lint:eslint`, `bun run lint:knip`, `bun run lint:fallow`, `bun run lint:oxfmt`, `bun run lint:markdownlint`, `bun run lint:marketplace`) and `openspec validate add-no-loop-label --strict`. Verify that all pass.
- [ ] 6.2 With the person's go-ahead, add `no-loop` to a Beads task (Beads needs no bootstrap) and run this worktree's runner, not the installed copy: `bun plugins/autonomous/src/run.ts --loop` (one dry iteration) and `bun plugins/autonomous/src/run.ts --task beads:<id>`, both without `--apply`. Verify that the dry iteration's report lists the task under no-loop and that the supplied run reaches `launch` without the no-loop exclusion.

## Workflow follow-up

- After the merge and the release, the person runs the label bootstrap, which creates `no-loop` on Linear and GitHub.
- Archive the change with `openspec archive add-no-loop-label`.
