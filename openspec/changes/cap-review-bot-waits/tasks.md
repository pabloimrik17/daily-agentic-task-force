# Tasks

## 1. Read the push time

- [x] 1.1 Add `CheckSuite` (`{ app: string; createdAt: string }`) and `checkSuites(sha)` to the `PullRequests` port (`plugins/autonomous/src/pull-request/port.ts`), and implement it in `github.ts` as design D1 says: `GET repos/{owner}/{repo}/commits/{sha}/check-suites`, 100 a page, every page, read from `{ total_count, check_suites }`. Add a `check-suites.json` fixture and `github.test.ts` cases: one page, two pages, an empty list, and a malformed entry rejected with its path. Give every test fake of the port a `checkSuites` (`grep -rln "checkRuns:" plugins/autonomous/src`). Verify with `bun run typecheck` and `bunx vitest run plugins/autonomous/src/pull-request`.
- [ ] 1.2 Add a pure helper in `plugins/autonomous/src/review-bots/classify.ts` that returns the earliest `createdAt` of the suites, or the committer time when there is none (design D1). Verify with `classify.test.ts` cases: the earliest of several suites, and the committer time for an empty list.

## 2. Classify with the push time and the cap

- [ ] 2.1 Add `runMinutes` to `ExternalReviewConfig` (`types.ts`) and to `review-bots/test-fixtures.ts`. Change `botStates` to take the push time (design D6), start the wait for a missing check run at the later of the push time and the ready mark (D2), and cap a queued or in-progress run at `runMinutes` from its `startedAt`, or from the push time without one, with `minutesLeft` clamped to `runMinutes` and the reason `check run in progress for N minutes` (D3). Give `reviewing` a `minutesLeft` (D4). Keep each function at a cyclomatic complexity of 9 or less. Verify with `classify.test.ts` cases, the clock passed in, for each scenario of the `review-bots` delta: Within the wait, Wait run out, Commit older than its push, No check suite, Within the cap, Past the cap, Queued with no start time, New run after the cap, and a start time ahead of the clock showing no more than `runMinutes`.
- [ ] 2.2 Print `<bot> is reviewing, N minutes left` in `botReason` (`settled.ts`) and `reviewing, N minutes left` in `BOT_STATES` (`render.ts`). Verify with `settled.test.ts` and `report.test.ts` cases, and update the select report tests that print a reviewing bot (`bunx vitest run plugins/autonomous/src/select plugins/autonomous/src/review-bots`).
- [ ] 2.3 Read the check suites in `readFacts` (`read.ts`), in parallel with the check runs, threads and reviews, and pass the push time to `botStates`. A failed read returns `cannot read the check suites of pull request #N: <error>` (assumption A4). Verify with `read.test.ts` cases: the push time from the suites reaches the bot states, an empty list falls back to the committer time, and a failed read fails the read naming the check suites.

## 3. Configuration

- [x] 3.1 Add `runMinutes` to `EXTERNAL_KEYS` and to `externalConfig` in `plugins/autonomous/src/config.ts` as an integer of 0 or more (design D5). Set `waitMinutes` to 10 and add `runMinutes` 30 in `config.defaults.json` and `config.example.json`. Verify with config test cases: Block omitted gives 10 and 30; File written before runMinutes loads with `waitMinutes` 30 and `runMinutes` 30 and lists `review.external.runMinutes` as defaulted; a negative `runMinutes` is rejected with `$.review.external.runMinutes`.

## 4. Documentation

- [x] 4.1 In `plugins/autonomous/README.md`, update "The review bots" (the defaults block, the key table with `waitMinutes` counted from the push time and the new `runMinutes`, the state table with `reviewing` capped and the new reason, the push time read from the check suites, the Greptile paragraph), "The wait" (a reviewing bot shows its minutes left), the `external` line of the optional blocks summary, and item 4 of "Upgrading to the external review stage". Verify with `bun run lint:markdownlint` and `bunx oxfmt --check --no-error-on-unmatched-pattern plugins/autonomous/README.md`, and check that the README names no default of 30 for `waitMinutes` any more.

## 5. Integration

- [ ] 5.1 Run the repository checks and verify each passes: `bun run lint:oxfmt`, `bun run lint:eslint`, `bun run lint:knip`, `bun run lint:fallow`, `bun run lint:marketplace`, `bun run typecheck`, `bun run test`, and `openspec validate cap-review-bot-waits --strict`.

## Workflow follow-up

- Commit the implementation as `feat(autonomous)`, never `feat!`: the change is minor.
- Archive the change once the pull request's reviews are settled, and check that the archived `review-bots` spec keeps every existing scenario name.
