# Tasks

## 1. The label triage runs last

- [ ] 1.1 Add `runsDespite` to `Step` and make `runSteps` honour it (design D1, D2) in `plugins/autonomous/src/runner.ts`. Verify in `src/runner.test.ts`: a step that names an earlier step runs after that step waits or is not evaluable; a step between them that does not name it is skipped; a step not named still stops the run; the outcome is the first non-advance's even when the later step is `not-evaluable`; a later step alone not advancing sets the outcome; the questions of the later step reach the run.
- [ ] 1.2 Set `runsDespite: ["select", "launch"]` on `labelTriageStep` in `src/label-triage/step.ts` and move it to the end of `STEPS` in `src/run.ts`. Verify in `src/run.test.ts`, with the real steps: a run that launches before the first call of `label-triage`; the triage running after a `select` that waits, a `select` that is not evaluable and a `launch` that does not advance, with the outcome and exit code unchanged; no triage when `quota-gate` does not advance; a triage not evaluable after a launch gives exit code 3 with the launch in the report; `--apply` hands off a triage question after a launch; `--task` runs no triage. Replace the test that expects `select` not to run after a triage that is not evaluable, and update the tests that index the steps by position.
- [ ] 1.3 Cover the loop in `src/loop/loop.test.ts`, `src/loop/step-observer.test.ts` and `src/loop/notices.test.ts`; no source change is expected in `src/loop/`. Verify: a step wrapped by `observeSteps` keeps `runsDespite`; the first iteration's step lines come in the new order, also when `select` waits; the summary line says `▶ launched` when the triage after it is not evaluable, and names `select` when the triage follows a `select` that waits; `triage-me` detail lines still appear; a task loop (`src/run-task-loop.test.ts`) runs no triage.
- [ ] 1.4 Update the step order in `plugins/autonomous/README.md` (the list at the top, "The handoff", "What keeps it going", the notices example, the openings of "The `label-triage` step" and "The `select` step") and in `plugins/autonomous/commands/run.md` (its `description` and the list of steps). Say when the triage runs after a non-advance, how the outcome is set, and that in a run with a handoff `select` reads Beads before the triage's pull. Verify with `bun run lint:markdownlint`, `bunx oxfmt --check --no-error-on-unmatched-pattern plugins/autonomous/README.md plugins/autonomous/commands/run.md`, and by reading every hit of `grep -n "label-triage" plugins/autonomous/README.md plugins/autonomous/commands/*.md`.

## 2. The exclusion "labelled this run" goes away

- [ ] 2.1 Remove the exclusion (design D3) from `src/select/candidates.ts`, `src/select/step.ts`, `src/select/types.ts`, `src/select/render.ts` and `src/attempts/launch.ts`, and from the tests and fixtures that name it. Verify that `grep -rnE "labelled-this-run|labelledThisRun" plugins/autonomous/src` finds nothing, and with a `src/select/candidates.test.ts` or `src/select/step.test.ts` case for a complete task with a stale `triage-me`, excluded as triage-me, and a candidate once the mark is gone.
- [ ] 2.2 Remove it from `plugins/autonomous/README.md`: its row in the exclusion table, with the later rows and the "nineteenth" and "twentieth" below it renumbered, the paragraphs on tasks labelled in this run and on a mark removed in this run, and the sentence on it in "The `label-triage` step". Verify with `grep -n "labelled this run\|labelled in this run" plugins/autonomous/README.md` finding nothing, and the two Markdown checks of 1.4.

## 3. Integration

- [ ] 3.1 Run a dry iteration (`--loop` without `--apply`) and check that its report lists `label-triage` last, also when `select` or `launch` does not advance, and that nothing was written.
- [ ] 3.2 Run the repository checks and verify each passes: `bun run lint:oxfmt`, `bun run lint:eslint`, `bun run lint:markdownlint`, `bun run lint:knip`, `bun run lint:fallow`, `bun run lint:marketplace`, `bun run typecheck`, `bun run test`, and `openspec validate launch-before-label-triage --strict`.

## Workflow follow-up

- Before archiving, check whether DOT-129 (pull request #218) was archived first, and merge the two versions of "Candidates and exclusions" (design, Risks).
- After the release of both this change and DOT-247, check live that a real start of the loop launches its first session in under 2 minutes, from the log's `loop started` line to its `launch ended` line, including a start with about 20 tasks to judge. This does not block the merge.
