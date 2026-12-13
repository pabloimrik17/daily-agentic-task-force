# Design

## Context

See proposal.md, "Why". The current state that shapes the approach:

- `botStates` in `plugins/autonomous/src/review-bots/classify.ts` is pure, with the clock passed in. It reads each bot's latest check run on the head commit (`latestRun`: a run with no start time counts as the newest), maps a queued or in-progress run to `reviewing` with no limit, and a missing run to `waiting` until `waitMinutes` after `waitStart`, the later of the head commit's committer time and the last ready-for-review mark.
- `read.ts` (`readFacts`, `roundOf`) is the only caller of `botStates`. Selection's wait, the stage prerequisites and the task loop's launch all go through it, so one change there reaches the external review and wrap-up waits alike.
- The `PullRequests` port (`plugins/autonomous/src/pull-request/port.ts`) reads check runs (REST, paginated by `total_count`) but not check suites. `state()` is a GraphQL read shared by the merge guards and the transition guards.
- Verified in the grill on three recent head commits: GitHub creates one check suite per installed app (Greptile and CodeRabbit included, even with zero runs) within about two seconds of the push, one to two minutes after the committer time.
- `review.external` is filled key by key from `config.defaults.json` (`overlayExternal` in `plugins/autonomous/src/config.ts`), so a new key with a shipped default needs no change to a user's file (ADR 0003).
- The fallow audit allows a cyclomatic complexity of at most 9 in internal source.

## Goals / Non-Goals

**Goals:**

- Classification stays a pure function of the check runs, the push time, the pull request state, the configuration and the clock.
- Only the external review read pays for the new GitHub call; the merge and transition guards read nothing new.

**Non-Goals:**

- The answer wait of a round that pushed nothing (`answerReason` in `settled.ts`) keeps counting from the committer time (assumption A5).
- Telling a pull request opened directly as ready apart from one marked ready later (assumption A6).

## Decisions

### D1. Read the push time from the commit's check suites, through a new port read

A new port method, `checkSuites(sha)`, lists the check suites of a commit through `GET repos/{owner}/{repo}/commits/{sha}/check-suites`, every page, read as `check-runs` is (wrapped in `{ total_count, check_suites }`, 100 a page). Each suite is `{ app, createdAt }`. A pure helper takes the earliest `createdAt`, or the committer time when the list is empty. `readFacts` reads the suites beside the check runs, threads and reviews, and a failed read fails the read of the pull request with `cannot read the check suites of pull request #N: ...`.

Alternative: add `checkSuites` to the GraphQL `state()` query as `head.pushedAt`. It saves a call and changes no test fake, only fixture JSON. But `state()` is shared by the merge and transition guards, which do not need the push time. A connection nested under the head commit would also need its own paging to be sure of the earliest suite. The REST listing is also the read the grill verified.

### D2. The wait for a check run to appear starts at the push time

`waitStart` becomes the later of the push time (D1) and the last ready-for-review mark. Minutes left stay clamped to `waitMinutes`. `waitMinutes` keeps its key and its validation (an integer of 0 or more). Its shipped default drops to 10.

### D3. A queued or in-progress check run is capped at `runMinutes`

For the bot's latest run that is not completed, the cap starts at its `startedAt`, or at the push time when it has none. While `start + runMinutes` is ahead of the clock, the bot is `reviewing` with `minutesLeft`, rounded up and clamped to `runMinutes`, so a start time ahead of the clock never shows more than the cap. Afterwards it is `not-reviewing` with the reason `check run in progress for N minutes`, N being `runMinutes` (assumption A1).

`latestRun` is unchanged: a newer run of the same bot on the head commit, such as the run started by `@coderabbitai review`, is the one read, with its own start and its own cap.

### D4. The reviewing state carries its minutes left

`BotState`'s `reviewing` variant gains `minutesLeft`, as `waiting` has. `botReason` in `settled.ts` prints `<bot> is reviewing, N minutes left`, and `BOT_STATES` in `render.ts` prints `reviewing, N minutes left`. The JSON report gains the field, which is additive.

### D5. `runMinutes` is an optional key of `review.external`

`runMinutes` joins `EXTERNAL_KEYS` and is read in `externalConfig` as an integer of 0 or more (assumption A2). It defaults to 30 in `config.defaults.json`. `config.example.json` shows 10 and 30. A file that sets `waitMinutes` and no `runMinutes` loads, and the report lists `review.external.runMinutes` among the defaulted keys.

### D6. `botStates` takes the push time as an input

`botStates` gains the push time as an argument, computed by `read.ts` from the check suites and the head commit. Classification stays pure. The new helpers (push time, cap) are small functions, so none passes the fallow budget.

## Assumptions

The task is AFK; these fill gaps the definition leaves. A reviewer can overturn any of them without changing the approach.

- **A1.** The N of `check run in progress for N minutes` is `runMinutes`, not the minutes elapsed. It parallels `no check run in N minutes`, which names `waitMinutes`, and keeps the reason the same from one run to the next.
- **A2.** `runMinutes` accepts 0, as `waitMinutes` does. 0 means a running check run never holds the wait.
- **A3.** A queued run with no start time counts from the push time alone, not from the later of the push and the ready mark, as the definition says.
- **A4.** Only an empty list of check suites falls back to the committer time. A list that cannot be read makes the pull request unreadable, as a check run list does, so a GitHub failure never shortens a wait silently.
- **A5.** `answerWaitMinutes` and its start are not touched: changing `answerWaitMinutes` is a non-goal.
- **A6.** A pull request opened directly as ready has no ready-for-review mark, so its wait counts from the push time. The runner opens drafts and marks them ready, so this matters only for pull requests opened by hand, as it does today.
- **A7.** (Implementation) One rule computes the minutes left of the wait and of the cap: whole minutes, rounded up and clamped to the setting, and none left once they reach 0. With `waitMinutes` or `runMinutes` at 0, a bot is never `waiting` or `reviewing` with 0 minutes left, even when the ready mark or the start time is ahead of the clock: it is not reviewing at once, as A2 intends.

## Risks / Trade-offs

- [The same commit was pushed earlier to another branch, so its earliest check suite predates this pull request's push] → The wait is shorter and errs toward launching early, with the bot named not reviewing. This is the same trade-off the committer time made, and rarer. The ready mark still bounds the wait for runner pull requests.
- [A bot that really reviews for longer than 30 minutes is cut off] → `runMinutes` is a setting. The longest measured run took about 13 minutes.
- [A bot's check run appears after 10 minutes, in the measured tail of up to 16] → The bot is reported not reviewing for that read only. It counts as reviewing again as soon as its run appears, if the stage has not launched yet. `waitMinutes` is a setting.
- [One more GitHub REST call per read of a pull request in `external-review` or `wrap-up`] → It runs in parallel with the reads already made, and only for tasks that reach that wait.
- [Every test fake of `PullRequests` must gain `checkSuites`] → A mechanical change, caught by the type checker.

## Migration Plan

A minor release of `autonomous`. No user's file needs to change. A file that sets `waitMinutes` to 30 keeps that wait, now counted from the push. To roll back, revert the release; a file that sets `runMinutes` is then rejected as an unknown key, so remove the key first.
