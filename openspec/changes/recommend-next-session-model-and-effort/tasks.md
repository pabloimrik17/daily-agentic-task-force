# Tasks

## 1. The recommendation's file and checks (design D1, D2)

- [ ] 1.1 Add `recommendationPath` and `receivedRecommendationPath` to `attempts/state.ts`, without opening either file in `readRecord` or `listRecords`. Test in `state.test.ts`: `listRecords` reads every attempt when both files are damaged. Verify: `state.test.ts` passes.
- [ ] 1.2 Add `sessions/recommendation.ts`: the schema id, the stages a recommendation of each stage may name (from `transitionRow`, with `grill-me` for `proposal`), and a strict parser that collects every fault and names the accepted values. Share the reason's normalisation with `advice.ts` and cut at 600 characters. Test: a valid file; not JSON; another schema; a missing and an unknown key; an unknown model, effort and stage, all named at once; an empty reason; a known stage that cannot come next; `wrap-up` for `ready-to-merge`; a reason with line breaks, control characters and over 600 characters. Verify: `recommendation.test.ts` and `advice.test.ts` pass, and `bun run lint:knip` reports no new import cycle.

## 2. Persist mode (design D3)

- [ ] 2.1 Read and check `recommendation.json` in `check` of `persist/persist.ts`, beside the required documents, so an invalid or unreadable one stops persist mode before any write. Test for a `grill-me` and a `verify` attempt: invalid (no tracker write, no receipt, exit 3, every fault named with the missing documents), then corrected and saved. Verify: `persist.test.ts` passes.
- [ ] 2.2 End the comment with the `## Session recommendation` section when there is one, and add the note when there is none. Test: the comment's first line and the summary are unchanged, the section is last, no section without a recommendation, and a rerun posts nothing. Verify: `persist.test.ts` passes.
- [ ] 2.3 Add `recommendation` to `PersistReport`, and the `recommendation:` line to the text report only when there is one. Test both reports for a valid, a missing and a refused recommendation. Verify: `persist.test.ts` passes.
- [ ] 2.4 Document it in the README's Persist mode section (the table, what it requires, what it writes, the report and its fields) and in `commands/run.md` (what `--persist` saves, and the causes of exit 3). Verify: `bun run lint:markdownlint` and `bun run lint:oxfmt` pass, and the tests that read those files pass.

## 3. The stage prompts (design D4, D5)

- [ ] 3.1 Add `stages/recommendation-prompt.ts` with the text of D5, built from the accepted models and efforts and from the cases a prompt gives it. Follow the `mattpocock-skills:writing-for-agents` skill when settling the wording. Test: the path, the five keys, every model and effort, the any-combination sentence, and the correct, delete and never-a-blocker rule. Verify: its test passes.
- [ ] 3.2 Add the file's path to `Paths`, put the text at the end of `summarySection`, and name the file in the persist step of `closingSection` and of `blockedSection`. The refusal rule must come before each stage's rule for a failed persist mode. Pass each stage's cases, with the blocked case only where the prompt has the blocked section. Test in `openspec-stage.test.ts` and in the tests of `implement`, `verify`, `code-review` and `qa`, for `AFK` and `HITL`. Verify: those tests pass.
- [ ] 3.3 Give `external-review` and `wrap-up` their cases: their own stage after a round that acted, the next stage after the quiet round, and their own stage when blocked. Verify: `external-review.test.ts` and `wrap-up.test.ts` pass, each asserting the three cases.
- [ ] 3.4 Give `proposal` its cases, `grill-me` for a return included, and name the file in step 1 of `returnSteps`, saying that a refused recommendation is not the failed run that rule counts. Verify: `proposal.test.ts` passes for `AFK` and `HITL`.
- [ ] 3.5 Add the text to grill-me's section 4 and name the file in step 3 of its closing, for `proposal`. Verify: `grill-me.test.ts` passes, and the section numbers its steps cite are unchanged.
- [ ] 3.6 Add one test over every registered stage: the prompts from `grill-me` to `wrap-up` name `recommendation.json` before the persist command, each stage they name is one persist mode accepts, and the prompts of `ready-to-merge` and `test` name no recommendation. Verify: `stages.test.ts` passes.
- [ ] 3.7 Document in the README what each stage's closing now writes, in the sections of the eight stages. Verify: `bun run lint:markdownlint` and `bun run lint:oxfmt` pass.

## 4. The judgement and the launch (design D6 to D9)

- [ ] 4.1 Extend `buildAdvicePrompt` and `adviseSession` with an optional recommendation: the fenced field and the paragraph of D7. Test: without one, the prompt equals today's text exactly; with one, the field is inside the fence, the paragraph and the untrusted-data sentence name it, and a reason with backticks or instructions stays fenced; a failed judgement gives the stage's default. Verify: `advice.test.ts` passes.
- [ ] 4.2 Add `attempts/received.ts`, the lookup of D6 over the records `launch` holds. Test: the newest for the stage; another stage's ignored; another task's ignored; a discarded and a retained attempt used; no receipt; a damaged newest one skipped with its fault reported; an unreadable file; none at all. Verify: `received.test.ts` passes.
- [ ] 4.3 In `adviceFor`, read it beside `readAdviceInputs`, each within its own 15 s, and only when the judgement is asked. Add a fault to `inputs.errors`. Keep the recommendation for a fallback and for the advice's own timeout. Test: one `claude -p` advice call; no read when pinned, disabled, `codex` or `test`; a read that hangs or throws still launches; a stalled `git diff` does not lose the recommendation. Verify: `launch.test.ts` and `launch.advice-deadline.test.ts` pass.
- [ ] 4.4 Write `received-recommendation.json` in the "write the prompt" action, only when there is one. Test: its content beside `advice.json`; no file without a recommendation; and that `record.json`, `launch.json` and `advice.json` hold exactly the keys they hold today, so an earlier version reads them. Verify: `launch.test.ts` and `state.test.ts` pass.
- [ ] 4.5 Add `recommendation` to `LaunchData` and the `recommended` field to `launch-render.ts`, above `session`. Test the text and the JSON in the dry run and with `--apply`, for `advised`, `fallback` and no recommendation. Verify: `launch.test.ts` passes.
- [ ] 4.6 Document it in the README: the session advice's inputs, the lookup, the report's field, the two files in the state directory's listing, and an upgrade note that an earlier version ignores both files. Verify: `bun run lint:markdownlint` and `bun run lint:oxfmt` pass.

## 5. Integration

- [ ] 5.1 In a scratch state directory (`AUTONOMOUS_STATE`), place a closed attempt of a real task with a saved recommendation for the task's current stage. Run `/autonomous:run --task <source>:<id>` without `--apply`, and once more without the file. Check that the first report shows the recommendation beside the chosen pair, that the second shows none, and that neither run writes to the tracker. Verify: both reports are quoted in the logbook entry.
- [ ] 5.2 Read the scratch state of 5.1, with both new files in it, with the last released version of the plugin. Verify: it lists every attempt with no error.
- [ ] 5.3 Run every check: `bun run lint:oxfmt`, `lint:eslint`, `lint:markdownlint`, `lint:knip`, `lint:fallow`, `lint:marketplace`, `typecheck` and `test`. Verify: all pass.
