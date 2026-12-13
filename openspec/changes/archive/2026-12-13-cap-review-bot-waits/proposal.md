# Proposal

## Why

The external review and wrap-up stages wait for every bot in `review.external.bots`. A bot that never leaves a check run on the head commit holds the wait for `waitMinutes` (30 by default), counted from the head commit's committer time, so a bot that never reviews the repository costs 30 minutes after every push. Greptile did this on https://github.com/pabloimrik17/daily-agentic-task-force/pull/154. A check run that stays queued or in progress holds the wait with no limit: on the same pull request, CodeRabbit's check stayed in progress for over an hour. Task: linear:DOT-233.

Measured on 256 commits of recent pull requests, CodeRabbit's and Pullfrog's check runs almost always appear within a minute of the push or of the ready mark, with a tail of about 16 minutes, and complete within about 13 minutes. Greptile has left no check run on any recent pull request.

## What Changes

- `waitMinutes` keeps its key and now means how long a bot's check run is waited for to appear. Its shipped default drops from 30 to 10.
- New optional setting `review.external.runMinutes` (shipped default 30): how long a bot's check run may stay queued or in progress before the bot counts as not reviewing, with the reason `check run in progress for N minutes`.
- The wait for a check run to appear starts at the push time, read as the earliest creation time of the head commit's check suites, or at the last ready-for-review mark, whichever is later. With no check suite on the head commit, the committer time stands in, as today.
- The cap on a running check run counts from its start time. A queued run with no start time counts from the push time.
- The bot's latest check run on the head commit is the one read, so a new run (for example after `@coderabbitai review`) makes the bot reviewing again, with its own cap.
- A reviewing bot shows its minutes left in the report: `<bot> is reviewing, N minutes left`.
- The README ("The review bots", "The wait", the optional blocks summary and the external review upgrade notes), `config.example.json` and `config.defaults.json` describe the new behaviour.
- No breaking change: an existing `waitMinutes` keeps loading, and a file without `runMinutes` takes the shipped default. It ships as a minor release of `autonomous`.

**Non-goals:**

- Re-requesting a review from a bot whose check run went past the cap (for example posting `@coderabbitai review`).
- Removing Greptile, or any other bot, from the shipped defaults.
- Handling any specific bot differently from the others.
- Changing `answerWaitMinutes` or the round limit.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `review-bots`: the review bot settings gain `runMinutes` and new defaults; a queued or in-progress check run is capped; the wait for a missing check run counts from the push time; the report shows the minutes left of a reviewing bot.

## Impact

- `plugins/autonomous/src/review-bots/`: `classify.ts` (bot states, the push time, the cap), `types.ts`, `settled.ts` and `render.ts` (the reviewing line), `read.ts` (the new read), `test-fixtures.ts`.
- `plugins/autonomous/src/pull-request/`: a new read of a commit's check suites in the `PullRequests` port and its GitHub adapter (`GET repos/{owner}/{repo}/commits/{sha}/check-suites`), and every test fake of the port.
- `plugins/autonomous/src/config.ts`, `config.defaults.json`, `config.example.json`.
- `plugins/autonomous/README.md`.
- The JSON report: a reviewing bot's state gains `minutesLeft` (additive).
- One more GitHub REST call per read of a pull request in `external-review` or `wrap-up`.
