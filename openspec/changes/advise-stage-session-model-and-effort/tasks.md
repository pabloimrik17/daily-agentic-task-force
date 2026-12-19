# Tasks

## 1. The reference comparison (design D9)

- [x] 1.1 Gather the 8 cases of D9 from this repository's tracker history and build each case's judgement input as D6 does. Keep the inputs in the comparison's scratch files, outside the repository. Verify: 8 inputs cover the D9 mix of stages and sizes.
- [x] 1.2 Run both prompt variants of D5, 3 times per case, on `sonnet`/`medium` through the `claude -p` call of `claude-print.ts`. Tabulate the answers, the stability, the anchoring and the plausibility of each case. Verify: 48 answers recorded.
- [x] 1.3 Apply D9's rule. Write the table, the measures and the choice into `design.md` under "Comparison result", and settle the bracketed line of the D5 prompt. Verify: `design.md` names the choice and the prompt in it has no bracket left.

## 2. Configuration: the `advice` block (design D3)

- [x] 2.1 Add the `advice` block to `config.defaults.json` with today's pairs (eight stages `opus`/`high`, ready-to-merge `sonnet`/`low`), `enabled: true`, `judge` `sonnet`/`medium` and every `pin: false`. Add a test that pins these shipped pairs, so the release changes no session's pair while the advice is off. Verify: the test passes.
- [x] 2.2 Parse the block in `config.ts`: block-level keys fill as `overlay` does, `stages` fills stage by stage and key by key as `review.external` does, and a stage key outside the advised stages is rejected. Test: a block omitted, `advice.stages.implement.pin` set alone, `advice.stages.test` rejected, `advice.judge.effort: "fast"` rejected, and the `defaulted` list. Verify: `bun run test` for `config.test.ts`.
- [x] 2.3 Add the block to `config.example.json`. Add `advice.*` rows to the README's table of shipped defaults, in the order `config-readme-order.test.ts` checks, and add `advice` to the list of optional blocks. Verify: `config-readme-order.test.ts` passes.

## 3. The judgement (design D5, D6)

- [x] 3.1 Add `sessions/advice.ts`: the accepted values, each stage's `stageWork` sentence, the schema, the prompt settled by task 1.3, payload validation (an off-list value or an empty reason is an error), reason normalisation, and `adviseSession`, which returns the advice with its origin following D4. Test with a fake exec: each origin, the prompt's wording (both, any combination, above or below by any distance), the fence, no quota field, an unknown model, an empty reason, and a failed call. Verify: `bun run test` for `advice.test.ts`.
- [x] 3.2 Add the task count beside `uncheckedTasks` in `stages/openspec-change.ts`: every task line and the unchecked ones, read from `<dir>/tasks.md` on a ref. Test: checked, unchecked, and loose checkbox marks. Verify: `bun run test` for `openspec-change.test.ts`.
- [x] 3.3 Add the input readers of D6: the task count at `implement`, from the context's change name and the local branch, and the diff size from `verify` on, from the merge base of `origin/<default branch>` and the branch, through `measureDiff` with an exec bound to `git -C <repository>`. A failed read gives unknown plus its error. Test: an implement count, a verify diff, an unreadable diff, and no inputs at grill-me. Verify: the targeted tests pass.
- [x] 3.4 Bound the judgement with its own exec of 60 s (`ADVICE_TIMEOUT_MS`) in `run.ts`, beside naming's. Update the README's sentence on time limits. Verify: a test with a hanging fake exec gives origin `fallback` with an error naming the timeout.

## 4. Launch, record and report (design D1, D2, D7, D8)

- [x] 4.1 Make `Stage.agentArgs` optional. Remove `opusHighArgs` and ready-to-merge's `AGENT_ARGS`; `test` keeps its fixed arguments. Update `stages.test.ts` and each stage's test that asserts its arguments. Verify: `bun run typecheck` and the stage tests pass.
- [x] 4.2 In `launch.ts`, run the advice in `plan()` concurrently with naming, only for an advised stage's `claude` session. Carry `advice` and `agentArgs` in `Plan`, write them in `begin()`, and have `createSession()` pass `record.agentArgs`. Test:
    - one `claude -p` advice call per launch;
    - the record and the session get the same pair;
    - no call when pinned, when disabled, at `test`, or for `codex`;
    - no call when a precondition fails;
    - a fallback still launches.

    Verify: `bun run test` for `launch.test.ts`.
- [x] 4.3 Add `advice.json` (`autonomous.advice.v1`) in `attempts/state.ts` and `AttemptRecord.advice` in `record.ts`. Write the file before the record, bound by `pendingAt`, and read it in `readRecord`, as `launch.json` is. Test:
    - a round trip;
    - an absent file and one bound to another record read as null;
    - a malformed file is an error naming it;
    - `record.json` holds no advice key, and a record written by this version parses with the earlier key list.

    Verify: `bun run test` for `record.test.ts` and `state.test.ts`.
- [x] 4.4 Report the advice: `LaunchData.advice` and `agentArgs`, the `session` field in `launch-render.ts`, the dry run's reason line, and `tierOf` returning `llm` when the advice was advised. Test the text and the JSON in the dry run and with `--apply`, for `advised`, `pinned`, `disabled`, `fallback` and no advice. Verify: `bun run test` for `launch.test.ts`.

## 5. Docs

- [x] 5.1 README: describe the session advice under `launch`, with the origins, the inputs, the fallback, `advice.json` and the report field. Add the row `session advice | llm, with a code fallback` to the `reconcile` and `launch` tiering table, and add the release note that earlier versions ignore `advice.json`. Verify: `bun run lint:markdownlint` and `bun run lint:oxfmt` pass.

## 6. Integration

- [x] 6.1 Run `/autonomous:run` without `--apply` against the real configuration, on a task it can launch (a task in `implement` when one is not `taken`; see design I9). Check that the report shows the pair, `advised` and a reason, and that the step's tier is `llm`. Rerun with `advice.enabled: false` and check that it shows the default with `disabled`. Verify: both reports are captured in the logbook entry.
- [x] 6.2 Run every check: `bun run lint:oxfmt`, `lint:eslint`, `lint:markdownlint`, `lint:knip`, `lint:fallow`, `lint:marketplace`, `typecheck` and `test`. Verify: all pass.
