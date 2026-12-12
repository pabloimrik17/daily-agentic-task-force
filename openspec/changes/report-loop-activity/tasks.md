# Tasks

## 1. Observed steps and their facts

- [x] 1.1 Add an observed-step wrapper for the loop (design D1): same `id` and `render`, its `run(ctx)` reports the start with the step's fact, times the step with an injected clock, and reports the end with the outcome, or `error` when the step throws, before rethrowing. Verify with unit tests: start before the step runs, end after it with its outcome and duration, `error` and the original error for a throwing step, `runSteps` order unchanged.
- [x] 1.2 Add the step fact function (design D2): `reconcile` counts the records in `OPEN_STATES`, only the task's with `ctx.args.task`, singular for one, no count when the records cannot be read; `launch` gives the emoji, stage and `<source>:<id>` of `select`'s `selected` unit, or the task alone with `ctx.args.task`; other steps none. Verify with unit tests for each scenario of autonomous-loop "Facts on the step lines" and task-loop "Facts on a task loop's step lines".

## 2. The loop writes the new lines

- [x] 2.1 Add the line formats to `plugins/autonomous/src/loop/notices.ts` (design D4): the start line and the step line for notices and standard output, through `oneLine`; and the log forms, text and JSON, with UTC times to the second and durations to one decimal. Verify with `loop/notices.test.ts` cases for each form, the `es-ES`/`Europe/Madrid` step time, and no escape character in either line.
- [x] 2.2 In `plugins/autonomous/src/loop/loop.ts`, add `stdout` to `LoopIo` and an observer argument to `iterate`; add the `tell` helper that records notices and writes them to standard output; record the start line after `writeLoopArgs` and before the first iteration (notices, standard output, log); write step start and end lines to the log in every iteration, step lines to standard output in every iteration, and to the notices only while the first-iteration flag of `LoopMemory` is set (design D3, D5, D6). Rewrite the file's header comment, which says the standard output stays empty. Verify with `loop/loop.test.ts` cases for each scenario of "Start line", "Step lines in the notices", "The loop's standard output", "Step log lines", "Iteration log" and "An iteration's lines are recorded together", the held run lock in the first iteration included.
- [x] 2.3 Wire it in `plugins/autonomous/src/run.ts` (design D1): `runLoopMode` wraps the steps with the observer `iterate` receives, and passes `stdout`; `runPipeline` and the dry iteration are untouched. Verify with `run.test.ts` and `run-task-loop.test.ts` cases: a loop and a task loop record the start line and step lines in their own notices, and `--loop` without `--apply` prints the same report as before.

## 3. Relay and documentation

- [x] 3.1 Update `plugins/autonomous/commands/loop.md` (step 5 and the Rules) and `plugins/autonomous/commands/loop-restart.md` (step 6) so the relay knows the first batches are a start line (`▷`) and step lines (`⋯`), shown verbatim in a code block with no text of its own (design D7). Verify by reading both files against "The command relays only notices", and with `bun run lint:markdownlint`.
- [x] 3.2 Update `plugins/autonomous/README.md`: the notice symbols table (`▷`, `⋯`), the notices example with a first iteration's start and step lines, the loop's standard output, and the `loop.log` row of the files table (start line, step start and end lines). Verify with `bun run lint:markdownlint` and `bunx oxfmt --check --no-error-on-unmatched-pattern plugins/autonomous/README.md plugins/autonomous/commands/loop.md plugins/autonomous/commands/loop-restart.md`.

## 4. Integration

- [x] 4.1 Run a real `--loop --apply` iteration against a scratch state directory (or the live one with no free slot) and check that the console shows the start line and each step line as it starts, `loop.notices` holds them only for the first iteration, and `loop.log` holds the start and end lines with durations.
- [x] 4.2 Run the repository checks and verify each passes: `bun run lint:oxfmt`, `bun run lint:eslint`, `bun run lint:knip`, `bun run lint:fallow`, `bun run typecheck`, `bun run test`, and `openspec validate report-loop-activity --strict`.

## Workflow follow-up

- Archive the change once the pull request's reviews are settled, and check that the archived `autonomous-loop` and `task-loop` specs read as the deltas say.
