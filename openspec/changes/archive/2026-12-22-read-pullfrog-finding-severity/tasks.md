# Tasks

## 1. Severity of an inline comment

- [x] 1.1 In `plugins/autonomous/src/review-bots/report.test.ts`, add Pullfrog first lines (to `FIRST_LINES` in `test-fixtures.ts`) and one test per Pullfrog scenario of the delta, `P0` and `P1` badges and prefixes included; rename "Pullfrog comment: every Pullfrog comment is WARNING" to say "with no mark". Verify with `bun run test` that the `CRITICAL` cases fail and the CodeRabbit, Greptile, `ci` and human cases still pass
- [x] 1.2 Add the Pullfrog parser to `plugins/autonomous/src/review-bots/severity.ts`, leave `GREPTILE_BADGE` as it is, and correct the comment that says Pullfrog leaves no mark; verify that the tests of 1.1 pass

## 2. Prompt

- [x] 2.1 In `plugins/autonomous/src/stages/review-round.ts`, replace "Pullfrog marks no severity." as design.md says, with assertions in `external-review.test.ts` and `wrap-up.test.ts` that each prompt states the equivalence; verify that they pass and that `grep -rn "marks no severity" plugins/autonomous/src` finds nothing

## 3. README

- [x] 3.1 Update the severity table in `plugins/autonomous/README.md`: add Pullfrog `P0` or `P1` to `CRITICAL` and `P2` to `WARNING`, replace "every Pullfrog comment" with a Pullfrog comment with no mark, and say under it how the mark is read; verify it matches the delta's requirement and passes `bun run lint:markdownlint` and `bun run lint:oxfmt`

## 4. Review bodies in wrap-up

- [x] 4.1 Add the review bots' other review bodies on the head commit to the wrap-up report and its prompt, with tests in `wrap-up-report.test.ts` and `wrap-up.test.ts`; verify that they pass

## 5. Integration

- [x] 5.1 Run `bun run typecheck`, `bun run lint:eslint`, `bun run lint:knip`, `bun run test` and `openspec validate read-pullfrog-finding-severity --strict`; all pass
