# Tasks

## 1. The retry in `naming.ts`

- [x] 1.1 Test first (`plugins/autonomous/src/sessions/naming.test.ts`, design D1 to D3): invalid then valid gives two calls, source `llm-retry` and a null error; the second prompt holds the rejected answer and its error inside the fenced block; two invalid answers give `fallback` with the second error; a failed first call and a timed-out first call make one call and give `fallback`; an invalid answer then a failed second call gives `fallback` with that call's error; a schema mismatch is retried with the returned JSON as the rejected answer; a valid first answer makes one call. Verify the new tests fail, then `bun run test` passes after 1.2.
- [x] 1.2 In `naming.ts`, let `infer` tell a rejected answer from a failed call, add the retry prompt and the `llm-retry` source (design D1 to D3). Verify with `bun run test`, `bun run typecheck` and `bun run lint:eslint`.

## 2. The source through the launch

- [x] 2.1 Test first (`plugins/autonomous/src/attempts/launch.test.ts`, design D4): the dry run says the name came on the second try, the launch report's JSON and text show `llm-retry`, the record saves `titleSource: "llm-retry"`, the step's tier is `llm`, and a record saved with `llm` or `fallback` still loads.
- [x] 2.2 Widen the source type in `launch.ts`, `record.ts` and the `state.ts` check, give the tier `llm` for `llm-retry` and add the dry-run wording (design D4). Verify with `bun run test` and `bun run typecheck`.

## 3. Integration

- [ ] 3.1 Run the repository checks and verify each passes: `bun run lint:oxfmt`, `bun run lint:eslint`, `bun run lint:markdownlint`, `bun run lint:knip`, `bun run lint:fallow`, `bun run typecheck`, `bun run test`, and `openspec validate retry-session-name-once --strict`.

## Workflow follow-up

- Archive the change once the pull request's reviews are settled, and check that the archived `stage-sessions` and `session-advice` specs read as the deltas say.
