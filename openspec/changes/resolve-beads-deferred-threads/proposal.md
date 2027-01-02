# Proposal

Task: beads:agentic-task-onsw

## Why

A created follow-up task resolves its finding's thread only when the record names it by URL, and Beads tasks have none. The thread of a deferred finding on a Beads task stays open, no wrap-up round is quiet, and the task cannot reach ready-to-merge (seen on https://github.com/pabloimrik17/daily-agentic-task-force/pull/168 and https://github.com/pabloimrik17/daily-agentic-task-force/pull/186).

## What Changes

- The findings record accepts `publication.followUp` as an http(s) URL, as today, or as `beads:<id>`. A `linear:` or `github:` reference is refused with a message to use the URL.
- Publish mode answers such an entry `deferred to beads:<id>` and resolves its thread as for a URL.
- The prompts of code review, QA, external review and wrap-up tell the agent to record a created Beads follow-up as `beads:<id>`, and the shared record example shows it.
- The wrap-up report and the quiet round already read `deferred to ` as answered: tests only.
- The README says both forms.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `finding-threads`: how a record names a created follow-up, the status line and thread state that follow, and what the prompts tell the agent.
- `code-review-stage`: a created follow-up may be named by a Beads reference.
- `wrap-up-stage`: the same for follow-ups confirmed in the session or by a `defer` reply.

## Impact

`plugins/autonomous`: `src/publish/record.ts`, the prompts under `src/stages/`, their tests, the tests of `src/publish/quiet.ts` and `src/review-bots/wrap-up-report.ts`, and `README.md`. No new dependency, and records with a URL or a proposed title keep working.
