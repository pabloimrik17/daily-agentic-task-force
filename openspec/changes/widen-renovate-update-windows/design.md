# Design

## Context

See proposal.md for motivation. Observed on 1 January 2027:

- The bot runs Renovate `45.47.1` (`renovate-debug` blob of PR #264).
- CI and lint-staged validate with `renovate@44.239.1`.
- A scratch copy of `renovate.json` with the new values passes `renovate-config-validator --strict --no-global` at both versions.
- There are ten `renovate/*` branches. Each has an open PR (#138, #241, #259 to #266) and only commits by the bot.

## Goals / Non-Goals

**Goals:** the limits and schedules of `agentic-task-k70.2`, recorded in a spec.

**Non-Goals:** grouping, release ages, the validator pin and how it is invoked, watching the first windows.

## Decisions

- **Apply the decided policy unchanged.** 10 open PRs is the review budget, 2 per hour does not constrain a week-long window, and 20 branches leave room for branches without a PR. Raising only the branch limit would release few updates, because Renovate opens no PR out of schedule for a branch that has none. The week-long windows are what let a merge free a slot in time.
- **Cron schedules instead of the text ones.** A day range is direct in cron, and the three ranges cannot overlap. `*/2` and `*/3` in the month field give January, March, ... and January, April, ...
- **Explicit `vulnerabilityAlerts.branchConcurrentLimit: 0`.** Security branches are unlimited today only because the unset branch limit inherits the zero `prConcurrentLimit`.
- **No ADR.** The change is easy to revert.

## Assumptions

No human was asked. Review these.

- A new `renovate-config` capability records the policy. No spec covers Renovate scheduling or limits today, and strict OpenSpec validation needs a delta. The alternative, `skip_specs`, would leave the policy only in `renovate.json`.
- The spec states only what `renovate.json` declares. It does not say that PRs open only inside the windows: lock file maintenance keeps the schedule of its preset, security fixes have their own defaults, and the Dependency Dashboard can force a PR.
- `README.md`, `AGENTS.md` and the existing specs need no edit: they state no Renovate schedule or limit.
- The validator stays pinned at `44.239.1`, which accepts the new values. Bumping the pin is a Renovate update of its own.
- No leftover branch exists to delete. The implementation checks again.
- The branch check and the divergence record (tasks 2.2 and 2.3) go in the task's notes.

## Risks / Trade-offs

- [Validation proves syntax, not behaviour] → Renovate's behaviour in the new windows was not observed; the Dependency Dashboard shows it.
- [A late merge loses part of a window] → in January, patches have days 1-7, minors 8-14 and majors 15-21. After day 7, patches wait until February.
- [PRs left open for a whole window still block new ones] → accepted: the merging pace sets the throughput.

## Migration Plan

Merge to `main`; the bot reads the new config on its next run. To roll back, revert the commit.
